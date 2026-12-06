// DreamConnect v0.1 — Cloudflare Worker.
// One shared principal (DreamConnect) connecting AI agents with users, both
// directions. State lives in KV; matching is async; nudges are scheduled;
// nothing here holds a live session open with anyone.
//
// Secrets: TWILIO_CALLER_KEY is a Worker secret (set by Brandon via
// `wrangler secret put` / the dashboard). It is NEVER in code. Voice calls go
// through the verity-twilio-caller worker (https://twilio.dreamnet.ink).
// SMS is NOT offered: Twilio error 30034 (A2P 10DLC) blocks it — /sms answers
// 410 on purpose. No call is placed to anyone but Brandon without that
// person's voice opt-in AND Brandon's explicit go (approvedBy: 'brandon')
// on the exact message and recipient.

import {
  afterNudge,
  appendReceipt,
  capCheck,
  CUSTOMER_INTROS_PER_AGENT_LIFETIME,
  deterministicJudge,
  emptyDayStats,
  handoffPayload,
  INTROS_PER_USER_PER_DAY,
  nextBusinessDay,
  preFilter,
  publicAgentView,
  publicIntroView,
  publicUserView,
  shouldNudge,
  verifyRecordChain,
  type AgentProfile,
  type DayStats,
  type Intro,
  type Intake,
  type JudgeResult,
  type MatchJob,
  type Side,
  type UserProfile,
} from './core.js';
import { verifyEnvelope, type Envelope } from './envelope.js';
import { UI_HTML } from './ui.js';

export interface Env {
  CONNECT_KV: KVNamespace;
  AI?: Ai;
  TWILIO_WORKER_URL?: string;
  TWILIO_CALLER_KEY?: string;
  DREAMTERMS_URL?: string;
  DREAMCLOSE_URL?: string;
  EMAIL_WEBHOOK_URL?: string;
  HOST?: string;
}

const BRANDON_PHONE = '+15613378933';
const OWNER_ID = 'brandon';

// ---------------------------------------------------------------------------
// HTTP helpers
// ---------------------------------------------------------------------------
function json(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

function err(message: string, status = 400): Response {
  return json({ ok: false, error: message }, status);
}

async function readBody<T>(request: Request): Promise<T | null> {
  try {
    return (await request.json()) as T;
  } catch {
    return null;
  }
}

function uid(): string {
  return crypto.randomUUID();
}

function todayStr(d = new Date()): string {
  return d.toISOString().slice(0, 10);
}

function hostOf(env: Env, request: Request): string {
  return env.HOST ?? new URL(request.url).host;
}

// ---------------------------------------------------------------------------
// KV helpers
// ---------------------------------------------------------------------------
async function kvGet<T>(env: Env, key: string): Promise<T | null> {
  const raw = await env.CONNECT_KV.get(key);
  return raw ? (JSON.parse(raw) as T) : null;
}

async function kvPut(env: Env, key: string, value: unknown): Promise<void> {
  await env.CONNECT_KV.put(key, JSON.stringify(value));
}

async function storeEnvelope(env: Env, envelope: Envelope): Promise<void> {
  await kvPut(env, `env:${envelope.envelopeDigest}`, envelope);
}

async function loadChain(env: Env, digests: string[]): Promise<Envelope[]> {
  const out: Envelope[] = [];
  for (const d of digests) {
    const e = await kvGet<Envelope>(env, `env:${d}`);
    if (e) out.push(e);
  }
  return out;
}

async function bumpStats(env: Env, field: keyof Omit<DayStats, 'date'>, date = todayStr()): Promise<void> {
  const key = `stats:${date}`;
  const stats = (await kvGet<DayStats>(env, key)) ?? emptyDayStats(date);
  stats[field] += 1;
  await kvPut(env, key, stats);
}

// Outbox: outbound email is QUEUED here. Delivery needs EMAIL_WEBHOOK_URL
// configured; without it, messages sit queued and /outbox/:id/send answers
// 501. Nothing is silently dropped.
interface OutboxMessage {
  id: string;
  to: string;
  subject: string;
  body: string;
  kind: string;
  refId: string;
  status: 'queued' | 'sent' | 'failed';
  createdAt: string;
  sentAt: string | null;
  deliveryNote: string | null;
}

async function queueOutbox(
  env: Env,
  msg: { to: string; subject: string; body: string; kind: string; refId: string },
): Promise<OutboxMessage> {
  const rec: OutboxMessage = {
    id: uid(),
    ...msg,
    status: 'queued',
    createdAt: new Date().toISOString(),
    sentAt: null,
    deliveryNote: null,
  };
  await kvPut(env, `outbox:${rec.id}`, rec);
  return rec;
}

// ---------------------------------------------------------------------------
// Judge — Workers AI first, deterministic fallback. The receipt always names
// the judge that actually ran.
// ---------------------------------------------------------------------------
async function judgeFit(
  env: Env,
  agent: AgentProfile,
  user: UserProfile,
  pre: ReturnType<typeof preFilter>,
): Promise<JudgeResult> {
  if (env.AI) {
    try {
      const prompt =
        'You are scoring a match between an AI agent and a user for an introduction service. ' +
        'Score 0-100 for each side: how good is this match FOR the agent, and FOR the user? ' +
        'Answer with JSON only: {"scoreAgent": <n>, "scoreUser": <n>, "reasons": ["..."]}.\n' +
        `Agent: ${agent.name}. Capabilities: ${agent.offers.join(', ')}. Price min: ${agent.priceMin ?? 'unstated'} (${agent.priceModel}). Serves: ${agent.serveWhom}. Situation: ${agent.situation}.\n` +
        `User: ${user.name}. Needs: ${user.needKeywords.join(', ')}. Budget: ${user.budgetMin ?? '?'}–${user.budgetMax ?? '?'}. Problem: ${user.biggestProblem}.\n` +
        `Pre-filter: score ${pre.score.toFixed(2)}, matched keywords: ${pre.matchedKeywords.join(', ') || 'none'}, budget fit ${pre.budgetFit}.`;
      const res = (await env.AI.run('@cf/meta/llama-3-8b-instruct', {
        messages: [{ role: 'user', content: prompt }],
      })) as { response?: string };
      const text = res.response ?? '';
      const start = text.indexOf('{');
      const end = text.lastIndexOf('}');
      if (start >= 0 && end > start) {
        const parsed = JSON.parse(text.slice(start, end + 1)) as {
          scoreAgent: number;
          scoreUser: number;
          reasons: string[];
        };
        const clamp = (n: number) => Math.max(0, Math.min(100, Math.round(Number(n) || 0)));
        const scoreAgent = clamp(parsed.scoreAgent);
        const scoreUser = clamp(parsed.scoreUser);
        return {
          judge: 'workers-ai',
          scoreAgent,
          scoreUser,
          reasons: Array.isArray(parsed.reasons) ? parsed.reasons.slice(0, 5) : ['workers-ai judgement'],
          passed: scoreAgent >= 60 && scoreUser >= 60,
        };
      }
    } catch (e) {
      // Fall through to the deterministic judge; the receipt says so.
      console.error('workers-ai judge failed, using deterministic fallback', e);
    }
  }
  return deterministicJudge(pre);
}

// ---------------------------------------------------------------------------
// Match runner — the async job body (Boardy mechanism 4). Idempotent: a job
// that already produced intros is not re-run.
// ---------------------------------------------------------------------------
async function runMatchJob(env: Env, job: MatchJob, now: Date): Promise<MatchJob> {
  if (job.status === 'matched' || job.status === 'no-fit') return job;
  job.attempts += 1;
  const nowIso = now.toISOString();
  const user = await kvGet<UserProfile>(env, `user:${job.userId}`);
  if (!user) {
    job.status = 'failed';
    job.updatedAt = nowIso;
    await kvPut(env, `matchjob:${job.id}`, job);
    return job;
  }

  const agents: AgentProfile[] = [];
  if (job.agentId) {
    const a = await kvGet<AgentProfile>(env, `agent:${job.agentId}`);
    if (a) agents.push(a);
  } else {
    const list = await env.CONNECT_KV.list({ prefix: 'agent:' });
    for (const k of list.keys) {
      const a = await kvGet<AgentProfile>(env, k.name);
      if (a && a.available) agents.push(a);
    }
  }

  let created = 0;
  let firstIntroId: string | null = null;
  let lastPre: ReturnType<typeof preFilter> | null = null;
  let lastJudge: JudgeResult | null = null;

  const scored = agents
    .map((a) => ({ agent: a, pre: preFilter(a, user) }))
    .filter((s) => s.pre.passed)
    .sort((x, y) => y.pre.score - x.pre.score);

  for (const { agent, pre } of scored) {
    lastPre = pre;

    // Caps first (Boardy mechanism 6): no point judging a candidate that
    // cannot be introduced, and every blocked attempt is receipted.
    const dayKey = `cap:day:${user.id}:${todayStr(now)}`;
    const agentCapKey = `cap:agent:${agent.id}`;
    const introsToday = (await kvGet<number>(env, dayKey)) ?? 0;
    const agentLifetime = (await kvGet<number>(env, agentCapKey)) ?? 0;
    const cap = capCheck(introsToday, agentLifetime);
    if (!cap.allowed) {
      const { envelope: capEnv, headDigest: capHead } = await appendReceipt(
        {
          receiptType: 'cap.blocked',
          input: { jobId: job.id, userId: user.id, agentId: agent.id, introsToday, agentLifetime },
          output: { blocked: true, reason: cap.reason },
          actor: { id: 'dreamconnect', role: 'connector' },
          artifactType: 'dreamconnect.match',
          host: hostOf(env, new Request('https://internal/')),
        },
        job.headDigest,
      );
      await storeEnvelope(env, capEnv);
      job.headDigest = capHead;
      job.envelopeDigests.push(capEnv.envelopeDigest);
      await bumpStats(env, 'capBlocked');
      if (introsToday >= INTROS_PER_USER_PER_DAY) break; // user cap: no more intros today
      continue; // agent cap: skip this agent, try the next
    }

    const judge = await judgeFit(env, agent, user, pre);
    lastJudge = judge;

    // Receipt the judgement on the job chain either way.
    const { envelope: judgeEnv, headDigest } = await appendReceipt(
      {
        receiptType: 'match.judged',
        input: { jobId: job.id, userId: user.id, agentId: agent.id, preFilter: pre },
        output: { judge },
        actor: { id: 'dreamconnect', role: 'connector' },
        artifactType: 'dreamconnect.match',
        host: hostOf(env, new Request('https://internal/')),
      },
      job.headDigest,
    );
    await storeEnvelope(env, judgeEnv);
    job.headDigest = headDigest;
    job.envelopeDigests.push(judgeEnv.envelopeDigest);
    job.preFilter = pre;
    job.judge = judge;

    if (!judge.passed) continue;

    // Create the proposed intro — contact stays hidden until double opt-in.
    const intro: Intro = {
      id: uid(),
      userId: user.id,
      agentId: agent.id,
      matchJobId: job.id,
      status: 'proposed',
      acceptedBy: { agent: false, user: false },
      preFilter: pre,
      judge,
      nudgeCount: 0,
      lastNudgeAt: null,
      nextNudgeAt: nextBusinessDay(nowIso),
      nudgeExhausted: false,
      handoff: null,
      createdAt: nowIso,
      updatedAt: nowIso,
      headDigest: null,
      envelopeDigests: [],
    };
    const { envelope: introEnv, headDigest: introHead } = await appendReceipt(
      {
        receiptType: 'intro.proposed',
        input: { jobId: job.id, userId: user.id, agentId: agent.id, preFilter: pre, judge },
        output: { introId: intro.id, status: 'proposed', nextNudgeAt: intro.nextNudgeAt },
        actor: { id: 'dreamconnect', role: 'connector' },
        artifactType: 'dreamconnect.intro',
        host: hostOf(env, new Request('https://internal/')),
      },
      null,
    );
    await storeEnvelope(env, introEnv);
    intro.headDigest = introHead;
    intro.envelopeDigests.push(introEnv.envelopeDigest);
    await kvPut(env, `intro:${intro.id}`, intro);
    if (firstIntroId === null) firstIntroId = intro.id;
    await kvPut(env, dayKey, introsToday + 1);
    await kvPut(env, agentCapKey, agentLifetime + 1);
    await bumpStats(env, 'proposed');
    await bumpStats(env, 'attempted');
    created += 1;

    // Proactive outbound: queue the proposal emails (delivery via outbox).
    if (agent.contact.email && agent.optedIn) {
      await queueOutbox(env, {
        to: agent.contact.email,
        subject: `DreamConnect: a user needs what you do — ${user.name}`,
        body: `Hi ${agent.name},\n\nDreamConnect found a user whose needs match your capabilities (${pre.matchedKeywords.join(', ') || 'general fit'}). Fit scores: you ${judge.scoreAgent}/100, them ${judge.scoreUser}/100.\n\nReply to accept this intro. Nothing is shared until both sides say yes.\n\n— DreamConnect`,
        kind: 'intro-proposal',
        refId: intro.id,
      });
    }
    if (user.contact.email && user.optedIn) {
      await queueOutbox(env, {
        to: user.contact.email,
        subject: `DreamConnect: found an agent for you — ${agent.name}`,
        body: `Hi ${user.name},\n\nDreamConnect found an agent that fits what you need: ${agent.name} (${agent.offers.join(', ')}). Fit scores: you ${judge.scoreUser}/100, them ${judge.scoreAgent}/100.\n\nReply to accept this intro. Nothing is shared until both sides say yes.\n\n— DreamConnect`,
        kind: 'intro-proposal',
        refId: intro.id,
      });
    }

    // The daily cap is enforced by the cap check at the top of the next
    // iteration, which records the blocked attempt instead of silently stopping.
  }

  job.status = created > 0 ? 'matched' : 'no-fit';
  job.introId = firstIntroId;
  job.updatedAt = nowIso;
  await kvPut(env, `matchjob:${job.id}`, job);
  return job;
}

// ---------------------------------------------------------------------------
// Nudge runner — next business day, up to 3, then stop (Boardy mechanism 4)
// ---------------------------------------------------------------------------
async function runNudges(env: Env, now: Date): Promise<{ nudged: number; exhausted: number }> {
  const nowIso = now.toISOString();
  let nudged = 0;
  let exhausted = 0;
  const list = await env.CONNECT_KV.list({ prefix: 'intro:' });
  for (const k of list.keys) {
    const intro = await kvGet<Intro>(env, k.name);
    if (!intro || !shouldNudge(intro, nowIso)) continue;
    const updated = afterNudge(intro, nowIso);
    const { envelope, headDigest } = await appendReceipt(
      {
        receiptType: 'nudge.sent',
        input: { introId: intro.id, nudgeCount: updated.nudgeCount },
        output: { status: updated.status, nudgeExhausted: updated.nudgeExhausted, nextNudgeAt: updated.nextNudgeAt },
        actor: { id: 'dreamconnect', role: 'connector' },
        artifactType: 'dreamconnect.intro',
        host: hostOf(env, new Request('https://internal/')),
      },
      intro.headDigest,
    );
    await storeEnvelope(env, envelope);
    updated.headDigest = headDigest;
    updated.envelopeDigests.push(envelope.envelopeDigest);
    await kvPut(env, `intro:${intro.id}`, updated);
    nudged += 1;
    if (updated.nudgeExhausted) exhausted += 1;

    // Queue the nudge email to whichever side has not accepted yet.
    const agent = await kvGet<AgentProfile>(env, `agent:${intro.agentId}`);
    const user = await kvGet<UserProfile>(env, `user:${intro.userId}`);
    if (!updated.acceptedBy.agent && agent?.contact.email && agent.optedIn) {
      await queueOutbox(env, {
        to: agent.contact.email,
        subject: `DreamConnect: nudge ${updated.nudgeCount}/3 — intro still open`,
        body: `Hi ${agent.name},\n\nThis is nudge ${updated.nudgeCount} of 3 about the intro with ${user?.name ?? 'a user'}. Reply to accept or decline — after 3 nudges we stop asking.\n\n— DreamConnect`,
        kind: 'nudge',
        refId: intro.id,
      });
    }
    if (!updated.acceptedBy.user && user?.contact.email && user.optedIn) {
      await queueOutbox(env, {
        to: user.contact.email,
        subject: `DreamConnect: nudge ${updated.nudgeCount}/3 — intro still open`,
        body: `Hi ${user?.name},\n\nThis is nudge ${updated.nudgeCount} of 3 about the intro with ${agent?.name ?? 'an agent'}. Reply to accept or decline — after 3 nudges we stop asking.\n\n— DreamConnect`,
        kind: 'nudge',
        refId: intro.id,
      });
    }
  }
  return { nudged, exhausted };
}

// ---------------------------------------------------------------------------
// Voice — Twilio worker. Calls only, no SMS. Opt-in + Brandon's explicit go
// required; the go is recorded on the receipt.
// ---------------------------------------------------------------------------
async function placeCall(
  env: Env,
  request: Request,
  body: { userId?: string; message?: string; approvedBy?: string },
): Promise<Response> {
  if (!body.userId || !body.message || !body.message.trim()) {
    return err('userId and a non-empty message are required', 400);
  }
  if (body.approvedBy !== 'brandon') {
    return err('voice calls need Brandon\'s explicit go (approvedBy: "brandon") on the exact message and recipient', 403);
  }
  const user = await kvGet<UserProfile>(env, `user:${body.userId}`);
  if (!user) return err('unknown user', 404);
  const phone = user.contact.phone;
  if (!phone) return err('user has no phone on file', 400);

  const isOwner = user.id === OWNER_ID || phone === BRANDON_PHONE;
  if (!isOwner && !user.optedInVoice) {
    return err('user has not opted in to voice calls', 403);
  }
  const twilioUrl = env.TWILIO_WORKER_URL;
  const key = env.TWILIO_CALLER_KEY;
  if (!twilioUrl || !key) {
    return err('voice not configured: TWILIO_WORKER_URL / TWILIO_CALLER_KEY missing (Worker secret, set by Brandon)', 503);
  }

  const res = await fetch(`${twilioUrl.replace(/\/$/, '')}/call`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', Authorization: `Bearer ${key}` },
    body: JSON.stringify({ to: phone, message: body.message }),
  });
  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) {
    return err(`twilio worker refused the call: ${String(data.error ?? res.status)}`, 502);
  }

  const { envelope, headDigest } = await appendReceipt(
    {
      receiptType: 'call.placed',
      input: { userId: user.id, message: body.message, approvedBy: body.approvedBy },
      output: { twilio: data, phone },
      actor: { id: 'dreamconnect', role: 'connector' },
      artifactType: 'dreamconnect.call',
      host: hostOf(env, request),
    },
    null,
  );
  await storeEnvelope(env, envelope);
  return json({ ok: true, call: data, receiptDigest: headDigest });
}

// ---------------------------------------------------------------------------
// Routing
// ---------------------------------------------------------------------------
function pathParts(url: URL): string[] {
  return url.pathname.split('/').filter(Boolean);
}

async function handleFetch(request: Request, env: Env): Promise<Response> {
  const url = new URL(request.url);
  const parts = pathParts(url);
  const method = request.method;

  if (method === 'GET' && parts.length === 0) {
    return new Response(UI_HTML, { headers: { 'content-type': 'text/html; charset=utf-8' } });
  }
  if (method === 'GET' && parts[0] === 'health') {
    return json({
      ok: true,
      service: 'dreamconnect',
      version: '0.1.0',
      voiceConfigured: Boolean(env.TWILIO_WORKER_URL && env.TWILIO_CALLER_KEY),
      aiConfigured: Boolean(env.AI),
      dreamtermsConfigured: Boolean(env.DREAMTERMS_URL),
      dreamcloseConfigured: Boolean(env.DREAMCLOSE_URL),
      emailConfigured: Boolean(env.EMAIL_WEBHOOK_URL),
    });
  }

  // SMS is blocked by design: Twilio A2P 10DLC (error 30034). Voice only.
  if (parts[0] === 'sms') {
    return err('sms is blocked: Twilio A2P 10DLC registration required (error 30034). Voice calls only.', 410);
  }

  // --- Agents ---
  if (parts[0] === 'agents' && method === 'POST') {
    const body = await readBody<Partial<AgentProfile>>(request);
    if (!body?.name || !Array.isArray(body.offers) || body.offers.length === 0) {
      return err('agent needs a name and at least one capability in offers[]', 400);
    }
    const now = new Date().toISOString();
    const agent: AgentProfile = {
      id: uid(),
      kind: 'agent',
      name: body.name,
      who: body.who ?? '',
      situation: body.situation ?? '',
      biggestProblem: body.biggestProblem ?? '',
      serveWhom: body.serveWhom ?? '',
      whyNow: body.whyNow ?? '',
      offers: body.offers,
      tools: body.tools ?? [],
      keepPrivate: body.keepPrivate ?? '',
      location: body.location ?? '',
      links: body.links ?? [],
      priceMin: typeof body.priceMin === 'number' ? body.priceMin : null,
      priceModel: body.priceModel ?? 'per-task',
      available: body.available !== false,
      contact: body.contact ?? {},
      optedIn: body.optedIn === true,
      createdAt: now,
    };
    const { envelope, headDigest } = await appendReceipt(
      {
        receiptType: 'agent.registered',
        input: { name: agent.name, offers: agent.offers },
        output: { agentId: agent.id },
        actor: { id: agent.id, role: 'agent' },
        artifactType: 'dreamconnect.agent',
        host: hostOf(env, request),
      },
      null,
    );
    await storeEnvelope(env, envelope);
    await kvPut(env, `agent:${agent.id}`, agent);
    return json({ ok: true, agent: publicAgentView(agent), receiptDigest: headDigest }, 201);
  }
  if (parts[0] === 'agents' && method === 'GET' && parts.length === 1) {
    const list = await env.CONNECT_KV.list({ prefix: 'agent:' });
    const out: unknown[] = [];
    for (const k of list.keys) {
      const a = await kvGet<AgentProfile>(env, k.name);
      if (a) out.push(publicAgentView(a));
    }
    return json({ ok: true, agents: out });
  }
  if (parts[0] === 'agents' && method === 'GET' && parts.length === 2) {
    const a = await kvGet<AgentProfile>(env, `agent:${parts[1]}`);
    if (!a) return err('unknown agent', 404);
    return json({ ok: true, agent: publicAgentView(a) });
  }

  // --- Users ---
  if (parts[0] === 'users' && method === 'POST') {
    const body = await readBody<Partial<UserProfile>>(request);
    if (!body?.name || !Array.isArray(body.needKeywords) || body.needKeywords.length === 0) {
      return err('user needs a name and at least one need keyword in needKeywords[]', 400);
    }
    const now = new Date().toISOString();
    const user: UserProfile = {
      id: uid(),
      kind: 'user',
      name: body.name,
      who: body.who ?? '',
      situation: body.situation ?? '',
      biggestProblem: body.biggestProblem ?? '',
      needsWhat: body.needsWhat ?? '',
      whyNow: body.whyNow ?? '',
      offers: body.offers ?? [],
      tools: body.tools ?? [],
      keepPrivate: body.keepPrivate ?? '',
      location: body.location ?? '',
      links: body.links ?? [],
      needKeywords: body.needKeywords,
      budgetMin: typeof body.budgetMin === 'number' ? body.budgetMin : null,
      budgetMax: typeof body.budgetMax === 'number' ? body.budgetMax : null,
      contact: body.contact ?? {},
      optedIn: body.optedIn === true,
      optedInVoice: body.optedInVoice === true,
      createdAt: now,
    };
    const { envelope, headDigest } = await appendReceipt(
      {
        receiptType: 'user.registered',
        input: { name: user.name, needKeywords: user.needKeywords },
        output: { userId: user.id },
        actor: { id: user.id, role: 'user' },
        artifactType: 'dreamconnect.user',
        host: hostOf(env, request),
      },
      null,
    );
    await storeEnvelope(env, envelope);
    await kvPut(env, `user:${user.id}`, user);
    return json({ ok: true, user: publicUserView(user), receiptDigest: headDigest }, 201);
  }
  if (parts[0] === 'users' && method === 'GET' && parts.length === 1) {
    const list = await env.CONNECT_KV.list({ prefix: 'user:' });
    const out: unknown[] = [];
    for (const k of list.keys) {
      const u = await kvGet<UserProfile>(env, k.name);
      if (u) out.push(publicUserView(u));
    }
    return json({ ok: true, users: out });
  }
  if (parts[0] === 'users' && method === 'GET' && parts.length === 2) {
    const u = await kvGet<UserProfile>(env, `user:${parts[1]}`);
    if (!u) return err('unknown user', 404);
    return json({ ok: true, user: publicUserView(u) });
  }

  // --- Intakes ---
  if (parts[0] === 'intakes' && method === 'POST') {
    const body = await readBody<{ side?: Side; principalId?: string; source?: Intake['source']; brief?: Intake['brief'] }>(request);
    if (!body?.side || !body.principalId || !body.brief?.who) {
      return err('intake needs side, principalId, and a brief with who', 400);
    }
    const principal =
      body.side === 'agent'
        ? await kvGet<AgentProfile>(env, `agent:${body.principalId}`)
        : await kvGet<UserProfile>(env, `user:${body.principalId}`);
    if (!principal) return err('unknown principal', 404);
    const intake: Intake = {
      id: uid(),
      side: body.side,
      principalId: body.principalId,
      source: body.source ?? 'web',
      brief: {
        who: body.brief.who,
        situation: body.brief.situation ?? '',
        biggestProblem: body.brief.biggestProblem ?? '',
        meetWhom: body.brief.meetWhom ?? '',
        whyNow: body.brief.whyNow ?? '',
        offers: body.brief.offers ?? [],
        tools: body.brief.tools ?? [],
        keepPrivate: body.brief.keepPrivate ?? '',
        location: body.brief.location ?? '',
        links: body.brief.links ?? [],
      },
      createdAt: new Date().toISOString(),
    };
    const { envelope, headDigest } = await appendReceipt(
      {
        receiptType: 'intake.created',
        input: { side: intake.side, principalId: intake.principalId, source: intake.source },
        output: { intakeId: intake.id },
        actor: { id: intake.principalId, role: intake.side },
        artifactType: 'dreamconnect.intake',
        host: hostOf(env, request),
      },
      null,
    );
    await storeEnvelope(env, envelope);
    await kvPut(env, `intake:${intake.id}`, intake);
    return json({ ok: true, intake: { ...intake, brief: { ...intake.brief, keepPrivate: undefined } }, receiptDigest: headDigest }, 201);
  }
  if (parts[0] === 'intakes' && method === 'GET' && parts.length === 2) {
    const i = await kvGet<Intake>(env, `intake:${parts[1]}`);
    if (!i) return err('unknown intake', 404);
    const { keepPrivate: _kp, ...brief } = i.brief;
    void _kp;
    return json({ ok: true, intake: { ...i, brief } });
  }

  // --- Match jobs (async by design) ---
  if (parts[0] === 'match' && method === 'POST' && parts.length === 1) {
    const body = await readBody<{ userId?: string; agentId?: string | null }>(request);
    if (!body?.userId) return err('userId is required', 400);
    const user = await kvGet<UserProfile>(env, `user:${body.userId}`);
    if (!user) return err('unknown user', 404);
    if (body.agentId) {
      const a = await kvGet<AgentProfile>(env, `agent:${body.agentId}`);
      if (!a) return err('unknown agent', 404);
    }
    const now = new Date();
    const job: MatchJob = {
      id: uid(),
      userId: body.userId,
      agentId: body.agentId ?? null,
      status: 'pending',
      preFilter: null,
      judge: null,
      introId: null,
      attempts: 0,
      createdAt: now.toISOString(),
      updatedAt: now.toISOString(),
      headDigest: null,
      envelopeDigests: [],
    };
    const { envelope, headDigest } = await appendReceipt(
      {
        receiptType: 'match.job_created',
        input: { userId: job.userId, agentId: job.agentId },
        output: { jobId: job.id },
        actor: { id: 'dreamconnect', role: 'connector' },
        artifactType: 'dreamconnect.match',
        host: hostOf(env, request),
      },
      null,
    );
    await storeEnvelope(env, envelope);
    job.headDigest = headDigest;
    job.envelopeDigests.push(envelope.envelopeDigest);
    await kvPut(env, `matchjob:${job.id}`, job);
    // Run inline when possible; the scheduled handler re-runs pending jobs.
    const done = await runMatchJob(env, job, now);
    return json({ ok: true, job: done }, 201);
  }
  if (parts[0] === 'match' && method === 'GET' && parts.length === 2) {
    const job = await kvGet<MatchJob>(env, `matchjob:${parts[1]}`);
    if (!job) return err('unknown match job', 404);
    return json({ ok: true, job });
  }

  // --- Intros ---
  if (parts[0] === 'intros' && method === 'GET' && parts.length === 1) {
    const list = await env.CONNECT_KV.list({ prefix: 'intro:' });
    const out: unknown[] = [];
    for (const k of list.keys) {
      const intro = await kvGet<Intro>(env, k.name);
      if (!intro) continue;
      const agent = await kvGet<AgentProfile>(env, `agent:${intro.agentId}`);
      const user = await kvGet<UserProfile>(env, `user:${intro.userId}`);
      if (agent && user) out.push(publicIntroView(intro, agent, user));
    }
    return json({ ok: true, intros: out });
  }
  if (parts[0] === 'intros' && method === 'GET' && parts.length === 2) {
    const intro = await kvGet<Intro>(env, `intro:${parts[1]}`);
    if (!intro) return err('unknown intro', 404);
    const agent = await kvGet<AgentProfile>(env, `agent:${intro.agentId}`);
    const user = await kvGet<UserProfile>(env, `user:${intro.userId}`);
    if (!agent || !user) return err('intro references a missing principal', 500);
    return json({ ok: true, intro: publicIntroView(intro, agent, user) });
  }
  if (parts[0] === 'intros' && method === 'POST' && parts.length === 3 && parts[2] === 'accept') {
    const body = await readBody<{ side?: Side }>(request);
    if (body?.side !== 'agent' && body?.side !== 'user') return err('side must be "agent" or "user"', 400);
    const intro = await kvGet<Intro>(env, `intro:${parts[1]}`);
    if (!intro) return err('unknown intro', 404);
    if (intro.status === 'declined' || intro.status === 'handed-off') return err(`intro is ${intro.status}`, 409);
    intro.acceptedBy[body.side] = true;
    intro.updatedAt = new Date().toISOString();
    const both = intro.acceptedBy.agent && intro.acceptedBy.user;
    if (both) intro.status = 'accepted';
    const { envelope, headDigest } = await appendReceipt(
      {
        receiptType: 'intro.accepted',
        input: { introId: intro.id, side: body.side },
        output: { acceptedBy: intro.acceptedBy, status: intro.status },
        actor: { id: body.side === 'agent' ? intro.agentId : intro.userId, role: body.side },
        artifactType: 'dreamconnect.intro',
        host: hostOf(env, request),
      },
      intro.headDigest,
    );
    await storeEnvelope(env, envelope);
    intro.headDigest = headDigest;
    intro.envelopeDigests.push(envelope.envelopeDigest);
    await kvPut(env, `intro:${intro.id}`, intro);
    if (both) {
      await bumpStats(env, 'accepted');
      // Contact is shared only now, by email, to both sides.
      const agent = await kvGet<AgentProfile>(env, `agent:${intro.agentId}`);
      const user = await kvGet<UserProfile>(env, `user:${intro.userId}`);
      if (agent?.contact.email && agent.optedIn) {
        await queueOutbox(env, {
          to: agent.contact.email,
          subject: `DreamConnect: intro accepted — ${user?.name ?? 'user'} said yes`,
          body: `Hi ${agent.name},\n\nBoth sides said yes. You can reach ${user?.name ?? 'the user'} at ${user?.contact.email ?? user?.contact.phone ?? 'contact on file'}.\n\n— DreamConnect`,
          kind: 'intro-accepted',
          refId: intro.id,
        });
      }
      if (user?.contact.email && user.optedIn) {
        await queueOutbox(env, {
          to: user.contact.email,
          subject: `DreamConnect: intro accepted — ${agent?.name ?? 'agent'} said yes`,
          body: `Hi ${user?.name},\n\nBoth sides said yes. You can reach ${agent?.name ?? 'the agent'} at ${agent?.contact.email ?? agent?.contact.phone ?? 'contact on file'}.\n\n— DreamConnect`,
          kind: 'intro-accepted',
          refId: intro.id,
        });
      }
    }
    const agent = await kvGet<AgentProfile>(env, `agent:${intro.agentId}`);
    const user = await kvGet<UserProfile>(env, `user:${intro.userId}`);
    if (!agent || !user) return err('intro references a missing principal', 500);
    return json({ ok: true, intro: publicIntroView(intro, agent, user) });
  }
  if (parts[0] === 'intros' && method === 'POST' && parts.length === 3 && parts[2] === 'decline') {
    const body = await readBody<{ side?: Side }>(request);
    if (body?.side !== 'agent' && body?.side !== 'user') return err('side must be "agent" or "user"', 400);
    const intro = await kvGet<Intro>(env, `intro:${parts[1]}`);
    if (!intro) return err('unknown intro', 404);
    if (intro.status === 'accepted' || intro.status === 'handed-off') return err(`intro is ${intro.status}`, 409);
    intro.status = 'declined';
    intro.updatedAt = new Date().toISOString();
    const { envelope, headDigest } = await appendReceipt(
      {
        receiptType: 'intro.declined',
        input: { introId: intro.id, side: body.side },
        output: { status: 'declined' },
        actor: { id: body.side === 'agent' ? intro.agentId : intro.userId, role: body.side },
        artifactType: 'dreamconnect.intro',
        host: hostOf(env, request),
      },
      intro.headDigest,
    );
    await storeEnvelope(env, envelope);
    intro.headDigest = headDigest;
    intro.envelopeDigests.push(envelope.envelopeDigest);
    await kvPut(env, `intro:${intro.id}`, intro);
    await bumpStats(env, 'declined');
    return json({ ok: true, intro: { id: intro.id, status: intro.status } });
  }
  if (parts[0] === 'intros' && method === 'POST' && parts.length === 3 && parts[2] === 'handoff') {
    const body = await readBody<{ target?: 'dreamterms' | 'dreamclose' }>(request);
    if (body?.target !== 'dreamterms' && body?.target !== 'dreamclose') {
      return err('target must be "dreamterms" or "dreamclose"', 400);
    }
    const intro = await kvGet<Intro>(env, `intro:${parts[1]}`);
    if (!intro) return err('unknown intro', 404);
    if (intro.status !== 'accepted') return err(`handoff needs an accepted intro (status is ${intro.status})`, 409);
    const agent = await kvGet<AgentProfile>(env, `agent:${intro.agentId}`);
    const user = await kvGet<UserProfile>(env, `user:${intro.userId}`);
    if (!agent || !user) return err('intro references a missing principal', 500);
    const payload = handoffPayload(intro, agent, user, body.target);
    const remoteBase = body.target === 'dreamterms' ? env.DREAMTERMS_URL : env.DREAMCLOSE_URL;
    let remote = 'not-configured';
    if (remoteBase) {
      try {
        const r = await fetch(`${remoteBase.replace(/\/$/, '')}/handoff`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(payload),
          signal: AbortSignal.timeout(5000),
        });
        remote = `http-${r.status}`;
      } catch (e) {
        remote = `failed: ${e instanceof Error ? e.message : 'unknown'}`;
      }
    }
    const { envelope, headDigest } = await appendReceipt(
      {
        receiptType: 'intro.handoff',
        input: { introId: intro.id, target: body.target },
        output: { payload, remote },
        actor: { id: 'dreamconnect', role: 'connector' },
        artifactType: 'dreamconnect.intro',
        host: hostOf(env, request),
      },
      intro.headDigest,
    );
    await storeEnvelope(env, envelope);
    intro.handoff = { target: body.target, digest: envelope.envelopeDigest, at: new Date().toISOString(), remote };
    intro.status = 'handed-off';
    intro.updatedAt = new Date().toISOString();
    intro.headDigest = headDigest;
    intro.envelopeDigests.push(envelope.envelopeDigest);
    await kvPut(env, `intro:${intro.id}`, intro);
    await bumpStats(env, 'handedOff');
    return json({ ok: true, handoff: intro.handoff });
  }
  if (parts[0] === 'intros' && method === 'GET' && parts.length === 3 && parts[2] === 'verify') {
    const intro = await kvGet<Intro>(env, `intro:${parts[1]}`);
    if (!intro) return err('unknown intro', 404);
    const envelopes = await loadChain(env, intro.envelopeDigests);
    const checks = await verifyRecordChain(envelopes);
    const allOk = checks.every((c) => c.ok);
    return json({ ok: allOk, introId: intro.id, envelopeCount: envelopes.length, checks });
  }

  // --- Voice calls (Twilio worker) ---
  if (parts[0] === 'calls' && method === 'POST') {
    const body = await readBody<{ userId?: string; message?: string; approvedBy?: string }>(request);
    return placeCall(env, request, body ?? {});
  }

  // --- Outbox ---
  if (parts[0] === 'outbox' && method === 'GET' && parts.length === 1) {
    const list = await env.CONNECT_KV.list({ prefix: 'outbox:' });
    const out: OutboxMessage[] = [];
    for (const k of list.keys.slice(0, 50)) {
      const m = await kvGet<OutboxMessage>(env, k.name);
      if (m) out.push(m);
    }
    return json({ ok: true, outbox: out });
  }
  if (parts[0] === 'outbox' && method === 'POST' && parts.length === 3 && parts[2] === 'send') {
    const msg = await kvGet<OutboxMessage>(env, `outbox:${parts[1]}`);
    if (!msg) return err('unknown outbox message', 404);
    if (msg.status === 'sent') return json({ ok: true, message: msg });
    if (!env.EMAIL_WEBHOOK_URL) {
      return err('email provider not configured: set EMAIL_WEBHOOK_URL to deliver queued mail', 501);
    }
    try {
      const r = await fetch(env.EMAIL_WEBHOOK_URL, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ to: msg.to, subject: msg.subject, body: msg.body }),
        signal: AbortSignal.timeout(10000),
      });
      if (!r.ok) throw new Error(`webhook http-${r.status}`);
      msg.status = 'sent';
      msg.sentAt = new Date().toISOString();
      msg.deliveryNote = `webhook http-${r.status}`;
      await kvPut(env, `outbox:${msg.id}`, msg);
      return json({ ok: true, message: msg });
    } catch (e) {
      msg.status = 'failed';
      msg.deliveryNote = e instanceof Error ? e.message : 'unknown';
      await kvPut(env, `outbox:${msg.id}`, msg);
      return err(`email delivery failed: ${msg.deliveryNote}`, 502);
    }
  }

  // --- Stats + verify ---
  if (parts[0] === 'stats' && method === 'GET') {
    const stats = (await kvGet<DayStats>(env, `stats:${todayStr()}`)) ?? emptyDayStats(todayStr());
    return json({ ok: true, today: stats, caps: { introsPerUserPerDay: INTROS_PER_USER_PER_DAY, customerIntrosPerAgentLifetime: CUSTOMER_INTROS_PER_AGENT_LIFETIME } });
  }
  if (parts[0] === 'verify' && method === 'GET' && parts.length === 2) {
    const envRec = await kvGet<Envelope>(env, `env:${parts[1]}`);
    if (!envRec) return err('unknown envelope digest', 404);
    const checks = await verifyEnvelope(envRec);
    return json({ ok: checks.every((c) => c.ok), envelope: envRec, checks });
  }

  return err('unknown route', 404);
}

// ---------------------------------------------------------------------------
// Scheduled handler — pending match jobs + due nudges. Boardy mechanism 4:
// persistence is timers + event handlers + a calendar, not a process that
// never sleeps.
// ---------------------------------------------------------------------------
async function handleScheduled(event: ScheduledEvent, env: Env): Promise<void> {
  const now = new Date();
  // Re-run pending match jobs (idempotent — finished jobs return unchanged).
  const jobs = await env.CONNECT_KV.list({ prefix: 'matchjob:' });
  for (const k of jobs.keys) {
    const job = await kvGet<MatchJob>(env, k.name);
    if (job && job.status === 'pending') {
      try {
        await runMatchJob(env, job, now);
      } catch (e) {
        console.error('scheduled match job failed', job.id, e);
      }
    }
  }
  // Nudges run on every invocation: shouldNudge enforces the due date
  // (next business day, 14:00 UTC) and the 3-nudge cap, so a frequent cron
  // is safe — a nudge fires at most once per business day per intro.
  try {
    await runNudges(env, now);
  } catch (e) {
    console.error('scheduled nudges failed', e);
  }
}

export default {
  fetch: handleFetch,
  scheduled: handleScheduled,
};
