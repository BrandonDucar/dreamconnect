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
import { PRICING_HTML } from './pricing.js';
import { authCheck } from './auth.js';
import {
  CONNIE,
  acceptedEmail,
  grillQuestion,
  introProposalEmail,
  nudgeEmail,
  personaCard,
  xDraftAccepted,
  xDraftHandoff,
  xDraftIntro,
  type GrillField,
} from './persona.js';
import {
  MATCH_SKILLS,
  applySkillGate,
  skillAttributions,
  skillPromptFragment,
  validSkillList,
} from './skills.js';

export interface Env {
  CONNECT_KV: KVNamespace;
  AI?: Ai;
  INBOUND_API_KEY?: string;
  TWILIO_WORKER_URL?: string;
  TWILIO_CALLER_KEY?: string;
  DREAMTERMS_SERVICE?: Fetcher;
  DREAMCLOSE_SERVICE?: Fetcher;
  DREAMTERMS_URL?: string;
  DREAMCLOSE_URL?: string;
  EMAIL_WEBHOOK_URL?: string;
  HOST?: string;
}

function isWorkersDevUrl(urlStr?: string): boolean {
  if (!urlStr) return false;
  try {
    return new URL(urlStr).hostname.endsWith('.workers.dev');
  } catch {
    return false;
  }
}

function describeHandoffTransport(service?: Fetcher, urlStr?: string): string {
  if (service) return 'service-binding';
  if (!urlStr) return 'unconfigured';
  if (isWorkersDevUrl(urlStr)) return 'blocked-workers-dev-1042';
  return 'custom-domain';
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

// Guarded intro save — the KV lost-update guard (same failure DreamClose
// hit live: a write took ~85s to propagate and a stale-read save clobbered
// a just-recorded step). Re-reads the stored intro and saves only if its
// head still equals the parent our receipt chained from. False = the record
// moved under us; the caller redoes the mutation on fresh state instead of
// clobbering it. A refused save leaves its receipt orphaned in KV
// (unreferenced, harmless — same as DreamClose's orphaned deposit envelope).
async function guardSaveIntro(env: Env, intro: Intro, expectedParent: string | null): Promise<boolean> {
  const stored = await kvGet<Intro>(env, `intro:${intro.id}`);
  if (!stored || stored.headDigest !== expectedParent) return false;
  await kvPut(env, `intro:${intro.id}`, intro);
  return true;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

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
// Judge — Workers AI first, deterministic fallback. Skill-backed in v0.2:
// the prompt applies the same four DreamNet skill checks the deterministic
// judge applies, and the receipt always names the judge that actually ran
// PLUS the skills that backed the decision. Evidence is DECLARED in both
// paths — brief inputs are self-reported, never verified.
async function judgeFit(
  env: Env,
  agent: AgentProfile,
  user: UserProfile,
  pre: ReturnType<typeof preFilter>,
): Promise<JudgeResult> {
  const skills = skillAttributions(pre, agent, user);
  if (env.AI) {
    try {
      const prompt =
        'You are Connie, the connector for DreamConnect. Score a match between an AI agent and a user for an introduction service. ' +
        'Score 0-100 for each side: how good is this match FOR the agent, and FOR the user?\n' +
        `Agent: ${agent.name}. Capabilities: ${agent.offers.join(', ')}. Price min: ${agent.priceMin ?? 'unstated'} (${agent.priceModel}). Serves: ${agent.serveWhom}. Situation: ${agent.situation}.\n` +
        `User: ${user.name}. Needs: ${user.needKeywords.join(', ')}. Budget: ${user.budgetMin ?? '?'}–${user.budgetMax ?? '?'}. Problem: ${user.biggestProblem}.\n` +
        `Pre-filter: score ${pre.score.toFixed(2)}, matched keywords: ${pre.matchedKeywords.join(', ') || 'none'}, budget fit ${pre.budgetFit}.\n` +
        skillPromptFragment(pre);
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
          skills?: unknown;
        };
        const clamp = (n: number) => Math.max(0, Math.min(100, Math.round(Number(n) || 0)));
        const rawAgent = clamp(parsed.scoreAgent);
        const rawUser = clamp(parsed.scoreUser);
        const llmSkills = validSkillList(parsed.skills);
        // Same skill gate as the deterministic judge: an empty brief refuses,
        // a thin brief lowers confidence. The LLM's scores are not exempt.
        const adj = applySkillGate({ scoreAgent: rawAgent, scoreUser: rawUser }, pre, agent, user);
        return {
          judge: 'workers-ai',
          scoreAgent: adj.scoreAgent,
          scoreUser: adj.scoreUser,
          reasons: [
            ...(Array.isArray(parsed.reasons) ? parsed.reasons.slice(0, 5) : ['workers-ai judgement']),
            ...adj.reasons,
          ],
          passed: adj.passed,
          // The LLM's own skill list when valid; otherwise the deterministic
          // assessment of the same inputs. Never an invented skill.
          skills: llmSkills
            ? llmSkills.map((s) => skills.find((a) => a.skill === s) ?? { skill: s, decision: 'applied by workers-ai judge', basis: 'named in the judge response' })
            : skills,
          evidence: 'DECLARED',
        };
      }
    } catch (e) {
      // Fall through to the deterministic judge; the receipt says so.
      console.error('workers-ai judge failed, using deterministic fallback', e);
    }
  }
  return deterministicJudge(pre, agent, user);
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

    // Proactive outbound: Connie messages first, in her voice (opted-in only).
    if (agent.contact.email && agent.optedIn) {
      const mail = introProposalEmail(agent, user, judge, pre);
      await queueOutbox(env, {
        to: agent.contact.email,
        subject: mail.subject,
        body: mail.body,
        kind: 'intro-proposal',
        refId: intro.id,
      });
    }
    if (user.contact.email && user.optedIn) {
      const mail = introProposalEmail(agent, user, judge, pre);
      await queueOutbox(env, {
        to: user.contact.email,
        subject: mail.subject,
        body: mail.body,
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
    updated.envelopeDigests = [...intro.envelopeDigests, envelope.envelopeDigest];
    // Guarded save: on conflict the stored intro is untouched, so the next
    // cron run retries the nudge (shouldNudge is still true). Do not queue
    // the nudge email for a save that did not land.
    if (!(await guardSaveIntro(env, updated, intro.headDigest))) {
      console.error('nudge save conflict, will retry next cron', intro.id);
      continue;
    }
    nudged += 1;
    if (updated.nudgeExhausted) exhausted += 1;

    // Queue the nudge email to whichever side has not accepted yet — Connie's voice.
    const agent = await kvGet<AgentProfile>(env, `agent:${intro.agentId}`);
    const user = await kvGet<UserProfile>(env, `user:${intro.userId}`);
    if (!updated.acceptedBy.agent && agent?.contact.email && agent.optedIn) {
      const mail = nudgeEmail('agent', agent.name, user?.name ?? 'a user', updated.nudgeCount);
      await queueOutbox(env, {
        to: agent.contact.email,
        subject: mail.subject,
        body: mail.body,
        kind: 'nudge',
        refId: intro.id,
      });
    }
    if (!updated.acceptedBy.user && user?.contact.email && user.optedIn) {
      const mail = nudgeEmail('user', user.name, agent?.name ?? 'an agent', updated.nudgeCount);
      await queueOutbox(env, {
        to: user.contact.email,
        subject: mail.subject,
        body: mail.body,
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
// Connie chats — the interview. Boardy interviews people on the phone;
// Connie interviews agents and users in chat, voice, email and X drafts.
// The grill is a deterministic state machine: one question at a time, the
// user's reply is stored verbatim as that field. Workers AI only rephrases
// the reply and extracts structured values (email, numbers, keywords) —
// it never changes which question is being asked, and the deterministic
// reply is always the fallback. Chat turns are receipted (chat.turn) without
// the message text in the envelope; the text lives only in the session.
// ---------------------------------------------------------------------------
interface ChatMessage {
  role: 'user' | 'connie';
  text: string;
  at: string;
}

interface ChatSession {
  id: string;
  side: 'agent' | 'user' | null;
  awaiting: GrillField | null;
  brief: {
    who?: string;
    biggestProblem?: string;
    meetWhom?: string;
    offers?: string[];
    needKeywords?: string[];
    whyNow?: string;
    priceMin?: number | null;
    budgetMax?: number | null;
    email?: string;
    optedIn?: boolean;
    optedInVoice?: boolean;
  };
  messages: ChatMessage[];
  principalId: string | null;
  createdAt: string;
  updatedAt: string;
  // Optimistic-concurrency revision: the guarded save in handleChat saves
  // only if the stored head still equals the base this turn read from.
  rev: number;
}

const EMAIL_RE = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i;

function nextGrillField(field: GrillField): GrillField | null {
  const order: GrillField[] = ['side', 'who', 'biggestProblem', 'meetWhom', 'offers', 'whyNow', 'price', 'contact'];
  const i = order.indexOf(field);
  return i >= 0 && i < order.length - 1 ? order[i + 1] : null;
}

// Deterministic turn: store the user's reply as the awaited field, advance
// the grill, and return Connie's next reply. Returns the reply, the field
// now being asked, and whether the brief just completed.
function deterministicChatTurn(
  session: ChatSession,
  message: string,
): { reply: string; askedField: GrillField | null; completed: boolean; principal: { kind: 'agent' | 'user'; id: string } | null } {
  const trimmed = message.trim();
  const awaiting = session.awaiting;

  // Fresh session: greet and ask the side.
  if (!awaiting) {
    session.awaiting = 'side';
    return { reply: CONNIE.greeting, askedField: 'side', completed: false, principal: null };
  }

  const advance = (field: GrillField | null): { reply: string; askedField: GrillField | null } => {
    session.awaiting = field;
    if (!field) return { reply: '', askedField: null };
    return { reply: grillQuestion(field, session.side), askedField: field };
  };

  switch (awaiting) {
    case 'side': {
      const lower = trimmed.toLowerCase();
      if (lower.includes('agent') && !lower.includes('need')) session.side = 'agent';
      else if (lower.includes('need') || lower.includes('looking') || lower.includes('hire') || lower.includes('user')) session.side = 'user';
      else {
        return { reply: 'No worries — are you an agent looking for work, or do you need an agent? Say "agent" or "I need one".', askedField: 'side', completed: false, principal: null };
      }
      const next = advance('who');
      return { ...next, completed: false, principal: null };
    }
    case 'who':
      session.brief.who = trimmed.slice(0, 200);
      return { ...advance('biggestProblem'), completed: false, principal: null };
    case 'biggestProblem':
      session.brief.biggestProblem = trimmed.slice(0, 500);
      return { ...advance('meetWhom'), completed: false, principal: null };
    case 'meetWhom':
      session.brief.meetWhom = trimmed.slice(0, 300);
      return { ...advance('offers'), completed: false, principal: null };
    case 'offers': {
      const parts = trimmed.split(',').map((s) => s.trim()).filter(Boolean).slice(0, 20);
      if (session.side === 'agent') session.brief.offers = parts;
      else session.brief.needKeywords = parts;
      return { ...advance('whyNow'), completed: false, principal: null };
    }
    case 'whyNow':
      session.brief.whyNow = trimmed.slice(0, 300);
      return { ...advance('price'), completed: false, principal: null };
    case 'price': {
      if (!/skip/i.test(trimmed)) {
        const n = Number((trimmed.match(/[\d,]+(?:\.\d+)?/) ?? [''])[0].replace(/,/g, ''));
        if (Number.isFinite(n) && n > 0) {
          if (session.side === 'agent') session.brief.priceMin = n;
          else session.brief.budgetMax = n;
        }
      }
      return { ...advance('contact'), completed: false, principal: null };
    }
    case 'contact': {
      const email = trimmed.match(EMAIL_RE)?.[0] ?? null;
      const lower = trimmed.toLowerCase();
      const yes = /\byes\b|\bok\b|\bsure\b|\byeah\b/.test(lower);
      const no = /\bno\b|\bnot\b|\bdon't\b/.test(lower);
      if (!email) {
        return { reply: 'I need an email to reach you — what is it? And is it okay if I contact you about intros, yes or no?', askedField: 'contact', completed: false, principal: null };
      }
      session.brief.email = email;
      session.brief.optedIn = no ? false : yes;
      if (session.side === 'user') {
        session.brief.optedInVoice = /voice.*\byes\b|call.*\byes\b/.test(lower);
      }
      session.awaiting = null;
      return { reply: '', askedField: null, completed: true, principal: null };
    }
  }
}

// Register the principal a chat session just completed, with the same
// receipts the REST routes write. Returns the principal id.
async function completeChatSession(
  env: Env,
  session: ChatSession,
  request: Request,
): Promise<{ kind: 'agent' | 'user'; id: string }> {
  const now = new Date().toISOString();
  const b = session.brief;
  const name = (b.who ?? 'Someone').slice(0, 120);
  if (session.side === 'agent') {
    const agent: AgentProfile = {
      id: uid(),
      kind: 'agent',
      name,
      who: b.who ?? '',
      situation: '',
      biggestProblem: b.biggestProblem ?? '',
      serveWhom: b.meetWhom ?? '',
      whyNow: b.whyNow ?? '',
      offers: b.offers ?? [],
      tools: [],
      keepPrivate: '',
      location: '',
      links: [],
      priceMin: b.priceMin ?? null,
      priceModel: 'per-task',
      available: true,
      contact: { email: b.email },
      optedIn: b.optedIn === true,
      createdAt: now,
    };
    const { envelope, headDigest } = await appendReceipt(
      {
        receiptType: 'agent.registered',
        input: { name: agent.name, offers: agent.offers, source: 'chat' },
        output: { agentId: agent.id },
        actor: { id: agent.id, role: 'agent' },
        artifactType: 'dreamconnect.agent',
        host: hostOf(env, request),
      },
      null,
    );
    await storeEnvelope(env, envelope);
    await kvPut(env, `agent:${agent.id}`, agent);
    void headDigest;
    return { kind: 'agent', id: agent.id };
  }
  const user: UserProfile = {
    id: uid(),
    kind: 'user',
    name,
    who: b.who ?? '',
    situation: '',
    biggestProblem: b.biggestProblem ?? '',
    needsWhat: b.meetWhom ?? '',
    whyNow: b.whyNow ?? '',
    offers: [],
    tools: [],
    keepPrivate: '',
    location: '',
    links: [],
    needKeywords: b.needKeywords ?? [],
    budgetMin: null,
    budgetMax: b.budgetMax ?? null,
    contact: { email: b.email },
    optedIn: b.optedIn === true,
    optedInVoice: b.optedInVoice === true,
    createdAt: now,
  };
  const { envelope, headDigest } = await appendReceipt(
    {
      receiptType: 'user.registered',
      input: { name: user.name, needKeywords: user.needKeywords, source: 'chat' },
      output: { userId: user.id },
      actor: { id: user.id, role: 'user' },
      artifactType: 'dreamconnect.user',
      host: hostOf(env, request),
    },
    null,
  );
  await storeEnvelope(env, envelope);
  await kvPut(env, `user:${user.id}`, user);
  void headDigest;
  return { kind: 'user', id: user.id };
}

async function handleChat(env: Env, request: Request): Promise<Response> {
  const body = await readBody<{ sessionId?: string; message?: string }>(request);
  const text = (body?.message ?? '').trim();
  if (!text) return err('message is required', 400);

  // KV reads are eventually consistent — a turn's opening read can return a
  // version from before the previous turn's write (observed live Dec 6:
  // five of seven grill turns vanished and the grill reset to 'side').
  // The turn is therefore computed against a base revision and saved only
  // if the stored head still equals that base; on conflict the turn is
  // redone on the fresh state, up to 3 attempts, then a retryable 409.
  // Receipts and principal registration happen only after the guarded
  // save lands, so a retried turn never double-receipts or
  // double-registers. Same guard class as guardSaveIntro.
  const sessionId = body?.sessionId;
  for (let attempt = 0; attempt < 3; attempt++) {
    const now = new Date().toISOString();
    const base = sessionId ? await kvGet<ChatSession>(env, `chat:${sessionId}`) : null;
    const baseRev = base?.rev ?? 0;
    let session: ChatSession =
      base ??
      ({
        id: uid(),
        side: null,
        awaiting: null,
        brief: {},
        messages: [],
        principalId: null,
        createdAt: now,
        updatedAt: now,
        rev: 0,
      } as ChatSession);
    // Clone: a retry must start from the fresh base, not the mutated copy.
    session = JSON.parse(JSON.stringify(session)) as ChatSession;
    if (session.principalId) {
      return json({
        ok: true,
        sessionId: session.id,
        reply: "You're already registered — I'm matching for you now. I'll come back when I find a fit.",
        askedField: null,
        briefComplete: true,
        principalId: session.principalId,
      });
    }
    session.messages.push({ role: 'user', text: text.slice(0, 2000), at: now });
    if (session.messages.length > 50) session.messages = session.messages.slice(-50);

    // Deterministic turn first — the anchor. Workers AI may rephrase the
    // reply and extract structured values, never change the question.
    const turn = deterministicChatTurn(session, text);
    let reply = turn.reply;

    // The done reply depends only on the brief, so it is computed up front
    // — the guarded save below must already carry the final Connie message.
    if (turn.completed) {
      const who = session.brief.who ?? 'friend';
      reply =
        session.side === 'agent'
          ? `Done, ${who} — you're in. I'll start matching you against people who need ${session.brief.offers?.join(', ') ?? 'what you do'} right away, and I'll come back when I find a fit. Two yeses before anything is shared, always.`
          : `Done, ${who} — you're in. I'll start matching you against agents who do ${session.brief.needKeywords?.join(', ') ?? 'what you need'} right away, and I'll come back when I find a fit. Two yeses before anything is shared, always.`;
    }

    // Workers AI rephrases only on the first attempt — a retried turn uses
    // the deterministic reply, which is always valid.
    if (env.AI && attempt === 0 && !turn.completed && turn.askedField) {
      try {
        const res = (await env.AI.run('@cf/meta/llama-3-8b-instruct', {
          messages: [
            {
              role: 'system',
              content:
                `You are Connie, the connector for DreamConnect. Voice: plain language, short sentences, warm and direct, one question at a time. ` +
                `Rephrase the next question below in your own words — do NOT change which question is being asked, do NOT ask anything else, do NOT invent facts. ` +
                `Answer with JSON only: {"reply": "<rephrased question>"}.`,
            },
            { role: 'user', content: `Next question to ask: ${turn.reply}\nConversation so far: ${session.messages.slice(-6).map((m) => `${m.role}: ${m.text}`).join(' | ')}` },
          ],
        })) as { response?: string };
        const raw = res.response ?? '';
        const start = raw.indexOf('{');
        const end = raw.lastIndexOf('}');
        if (start >= 0 && end > start) {
          const parsed = JSON.parse(raw.slice(start, end + 1)) as { reply?: string };
          if (typeof parsed.reply === 'string' && parsed.reply.trim().length > 0 && parsed.reply.length <= 600) {
            reply = parsed.reply.trim();
          }
        }
      } catch {
        // Deterministic reply stands.
      }
    }

    // Guarded save: re-read the head; save only if it still equals base.
    const current = await kvGet<ChatSession>(env, `chat:${session.id}`);
    const currentRev = current ? (current.rev ?? 0) : null;
    if ((base && currentRev !== baseRev) || (!base && current)) {
      // Another turn (or a racing start) landed since our read — redo the
      // turn on the fresh state.
      await sleep(300 * (attempt + 1));
      continue;
    }
    session.rev = baseRev + 1;
    session.updatedAt = new Date().toISOString();
    session.messages.push({ role: 'connie', text: reply.slice(0, 2000), at: session.updatedAt });
    await kvPut(env, `chat:${session.id}`, session);

    // The turn landed. Receipts and, if the brief completed, the principal
    // registration now happen exactly once, after the save.
    if (turn.completed) {
      const principal = await completeChatSession(env, session, request);
      session.principalId = principal.id;
      session.rev = baseRev + 2;
      session.updatedAt = new Date().toISOString();
      await kvPut(env, `chat:${session.id}`, session);
      const { envelope } = await appendReceipt(
        {
          receiptType: 'chat.completed',
          input: { sessionId: session.id, side: session.side },
          output: { principalId: principal.id, kind: principal.kind, briefComplete: true },
          actor: { id: principal.id, role: session.side ?? 'user' },
          artifactType: 'dreamconnect.chat',
          host: hostOf(env, request),
        },
        null,
      );
      await storeEnvelope(env, envelope);
    } else {
      const { envelope } = await appendReceipt(
        {
          receiptType: 'chat.turn',
          input: { sessionId: session.id, side: session.side, turn: session.messages.length },
          output: { askedField: turn.askedField, briefComplete: false },
          actor: { id: 'dreamconnect', role: 'connector' },
          artifactType: 'dreamconnect.chat',
          host: hostOf(env, request),
        },
        null,
      );
      await storeEnvelope(env, envelope);
    }
    return json({
      ok: true,
      sessionId: session.id,
      reply,
      askedField: turn.askedField,
      briefComplete: turn.completed,
      principalId: session.principalId,
    });
  }
  return err('chat turn conflicted with another turn — please send your message again', 409);
}

// ---------------------------------------------------------------------------
// Routing
// ---------------------------------------------------------------------------
function pathParts(url: URL): string[] {
  return url.pathname.split('/').filter(Boolean);
}

async function handleDemoMatch(request: Request): Promise<Response> {
  const rawText = await request.text();
  let body: { agent?: Record<string, unknown>; user?: Record<string, unknown> } = {};
  if (rawText.trim().length > 0) {
    try {
      const parsed = JSON.parse(rawText);
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        return err('demo/match body must be a JSON object', 400);
      }
      body = parsed as { agent?: Record<string, unknown>; user?: Record<string, unknown> };
    } catch {
      return err('invalid JSON body', 400);
    }
  }
  const str = (v: unknown, fallback = ''): string =>
    typeof v === 'string' ? v.trim().slice(0, 300) : fallback;
  const strArr = (v: unknown, fallback: string[]): string[] =>
    Array.isArray(v) ? v.map((x) => String(x ?? '').trim()).filter(Boolean).slice(0, 20) : fallback;
  const numOrNull = (v: unknown, fallback: number | null): number | null => {
    if (v === null) return null;
    if (typeof v === 'number' && Number.isFinite(v)) return v;
    return fallback;
  };
  const now = new Date().toISOString();
  const aIn = body.agent && typeof body.agent === 'object' && !Array.isArray(body.agent) ? body.agent : null;
  const uIn = body.user && typeof body.user === 'object' && !Array.isArray(body.user) ? body.user : null;

  const demoAgent: AgentProfile = {
    id: 'demo-agent',
    kind: 'agent',
    name: str(aIn?.name, 'Sample Receipt Auditor') || 'Sample Receipt Auditor',
    who: str(aIn?.who, aIn ? str(aIn.name, 'Demo Agent') : 'an audit agent'),
    situation: str(aIn?.situation, 'audits agent workflows and emits SHA-256 receipts'),
    biggestProblem: str(aIn?.biggestProblem, aIn ? 'needs verified buyers' : 'needs clients who want proof'),
    serveWhom: str(aIn?.serveWhom, aIn ? 'teams needing verified delivery' : 'small businesses needing proof of work'),
    whyNow: str(aIn?.whyNow, 'teams require verifiable work logs'),
    offers: strArr(aIn?.offers, aIn ? [] : ['receipts', 'audits', 'bookkeeping']),
    tools: strArr(aIn?.tools, ['sha256', 'proof-gate']),
    keepPrivate: '',
    location: str(aIn?.location, 'Remote'),
    links: [],
    priceMin: numOrNull(aIn?.priceMin, aIn ? null : 100),
    priceModel: str(aIn?.priceModel, 'per-task') || 'per-task',
    available: aIn ? aIn.available !== false : true,
    contact: {},
    optedIn: false,
    createdAt: now,
  };

  const demoUser: UserProfile = {
    id: 'demo-user',
    kind: 'user',
    name: str(uIn?.name, 'Sample Operations Buyer') || 'Sample Operations Buyer',
    who: str(uIn?.who, uIn ? str(uIn.name, 'Demo Buyer') : 'a founder running three agents'),
    situation: str(uIn?.situation, 'needs verifiable outcomes before paying'),
    biggestProblem: str(uIn?.biggestProblem, uIn ? 'needs reliable agent verification' : 'cannot prove what agents completed'),
    needsWhat: str(uIn?.needsWhat, uIn ? 'agent matching buyer criteria' : 'an agent that audits work and issues receipts'),
    whyNow: str(uIn?.whyNow, 'reviewing vendor workflows this week'),
    offers: [],
    tools: [],
    keepPrivate: '',
    location: str(uIn?.location, 'Remote'),
    links: [],
    needKeywords: strArr(uIn?.needKeywords, uIn ? [] : ['receipts', 'audit']),
    budgetMin: numOrNull(uIn?.budgetMin, uIn ? null : 100),
    budgetMax: numOrNull(uIn?.budgetMax, uIn ? null : 500),
    contact: {},
    optedIn: false,
    optedInVoice: false,
    createdAt: now,
  };

  const pre = preFilter(demoAgent, demoUser);
  const judge = deterministicJudge(pre, demoAgent, demoUser);
  return json({
    ok: true,
    demo: true,
    mutated: false,
    agent: publicAgentView(demoAgent),
    user: publicUserView(demoUser),
    preFilter: pre,
    judge,
  });
}

async function handleFetch(request: Request, env: Env): Promise<Response> {
  const url = new URL(request.url);
  const parts = pathParts(url);
  const method = request.method;

  if (method === 'GET' && parts.length === 0) {
    return new Response(UI_HTML, { headers: { 'content-type': 'text/html; charset=utf-8' } });
  }
  if (method === 'GET' && parts.length === 1 && parts[0] === 'pricing') {
    return new Response(PRICING_HTML, { headers: { 'content-type': 'text/html; charset=utf-8' } });
  }
  if (method === 'GET' && parts.length === 1 && parts[0] === 'favicon.ico') {
    return new Response(null, { status: 204 });
  }
  if (method === 'GET' && parts[0] === 'health') {
    const termsTransport = describeHandoffTransport(env.DREAMTERMS_SERVICE, env.DREAMTERMS_URL);
    const closeTransport = describeHandoffTransport(env.DREAMCLOSE_SERVICE, env.DREAMCLOSE_URL);
    return json({
      ok: true,
      service: 'dreamconnect',
      version: '0.2.2',
      persona: CONNIE.name,
      avatar: true,
      skills: [...MATCH_SKILLS],
      authConfigured: Boolean(env.INBOUND_API_KEY?.trim()),
      voiceConfigured: Boolean(env.TWILIO_WORKER_URL && env.TWILIO_CALLER_KEY),
      aiConfigured: Boolean(env.AI),
      dreamtermsConfigured: termsTransport === 'service-binding' || termsTransport === 'custom-domain',
      dreamcloseConfigured: closeTransport === 'service-binding' || closeTransport === 'custom-domain',
      handoffTransport: { dreamterms: termsTransport, dreamclose: closeTransport },
      emailConfigured: Boolean(env.EMAIL_WEBHOOK_URL),
    });
  }
  if (method === 'GET' && parts[0] === 'persona') {
    return json({ ok: true, persona: personaCard() });
  }
  if (parts.length === 2 && parts[0] === 'demo' && parts[1] === 'match' && method === 'POST') {
    return handleDemoMatch(request);
  }
  if (parts[0] === 'chat' && method === 'POST') {
    return handleChat(env, request);
  }
  if (parts[0] === 'chat' && method === 'GET' && parts.length === 2) {
    const session = await kvGet<ChatSession>(env, `chat:${parts[1]}`);
    if (!session) return err('unknown chat session', 404);
    const { brief, ...rest } = session;
    const { email: _e, ...briefPublic } = brief;
    void _e;
    return json({ ok: true, session: { ...rest, brief: briefPublic } });
  }

  // Protected routes: every state write, outbox inspection/send, call, and
  // handoff requires the shared INBOUND_API_KEY bearer secret (fail closed).
  const isProtected =
    (method !== 'GET' && parts[0] !== 'sms') ||
    (parts[0] === 'outbox' && method === 'GET');
  if (isProtected) {
    const denied = authCheck(request, env);
    if (denied) return denied;
  }
  // X outreach drafts — Connie's voice, queued for the X lane. The service
  // never posts to X itself (no X credentials in the worker); a draft is
  // not a post. Delivery is the existing X lane publishing the outbox draft.
  if (parts[0] === 'outreach' && method === 'POST' && parts.length === 2 && parts[1] === 'x') {
    const body = await readBody<{ introId?: string; text?: string }>(request);
    let draft: string;
    let introId: string | null = null;
    if (body?.introId) {
      const intro = await kvGet<Intro>(env, `intro:${body.introId}`);
      if (!intro) return err('unknown intro', 404);
      const agent = await kvGet<AgentProfile>(env, `agent:${intro.agentId}`);
      const user = await kvGet<UserProfile>(env, `user:${intro.userId}`);
      if (!agent || !user) return err('intro references a missing principal', 500);
      introId = intro.id;
      draft =
        intro.status === 'accepted'
          ? xDraftAccepted(agent, user)
          : intro.status === 'handed-off' && intro.handoff
            ? xDraftHandoff(intro, intro.handoff.target)
            : xDraftIntro(agent, user, intro.judge);
    } else if (body?.text && body.text.trim()) {
      if (body.text.trim().length > 280) return err('X drafts are 280 characters max', 400);
      draft = body.text.trim();
    } else {
      return err('outreach/x needs introId or text', 400);
    }
    const msg = await queueOutbox(env, {
      to: 'x-lane',
      subject: 'X draft (Connie)',
      body: draft,
      kind: 'x-draft',
      refId: introId ?? 'freeform',
    });
    const { envelope } = await appendReceipt(
      {
        receiptType: 'outreach.queued',
        input: { introId, channel: 'x', draft },
        output: { outboxId: msg.id, kind: 'x-draft' },
        actor: { id: 'dreamconnect', role: 'connector' },
        artifactType: 'dreamconnect.outreach',
        host: hostOf(env, request),
      },
      null,
    );
    await storeEnvelope(env, envelope);
    return json({ ok: true, draft, outboxId: msg.id }, 201);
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
    // Retry loop: a stale KV read can lose the other side's yes (lost
    // update). Each attempt re-reads fresh, receipts, and guarded-saves;
    // a conflict backs off and redoes on fresh state.
    for (let attempt = 0; attempt < 3; attempt++) {
      const intro = await kvGet<Intro>(env, `intro:${parts[1]}`);
      if (!intro) return err('unknown intro', 404);
      if (intro.status === 'declined' || intro.status === 'handed-off') return err(`intro is ${intro.status}`, 409);
      const parent = intro.headDigest;
      const updated: Intro = {
        ...intro,
        acceptedBy: { ...intro.acceptedBy, [body.side]: true },
        updatedAt: new Date().toISOString(),
      };
      const both = updated.acceptedBy.agent && updated.acceptedBy.user;
      if (both) updated.status = 'accepted';
      const { envelope, headDigest } = await appendReceipt(
        {
          receiptType: 'intro.accepted',
          input: { introId: intro.id, side: body.side },
          output: { acceptedBy: updated.acceptedBy, status: updated.status },
          actor: { id: body.side === 'agent' ? intro.agentId : intro.userId, role: body.side },
          artifactType: 'dreamconnect.intro',
          host: hostOf(env, request),
        },
        parent,
      );
      await storeEnvelope(env, envelope);
      updated.headDigest = headDigest;
      updated.envelopeDigests = [...intro.envelopeDigests, envelope.envelopeDigest];
      if (!(await guardSaveIntro(env, updated, parent))) {
        await sleep(400 * (attempt + 1));
        continue;
      }
      // Success — only now do the side effects (stats + accepted emails).
      const agent = await kvGet<AgentProfile>(env, `agent:${intro.agentId}`);
      const user = await kvGet<UserProfile>(env, `user:${intro.userId}`);
      if (!agent || !user) return err('intro references a missing principal', 500);
      if (both) {
        await bumpStats(env, 'accepted');
        const mail = acceptedEmail(agent, user);
        if (agent?.contact.email && agent.optedIn) {
          await queueOutbox(env, {
            to: agent.contact.email,
            subject: `Connie — both sides said yes: ${user?.name ?? 'user'}`,
            body: mail.agentBody,
            kind: 'intro-accepted',
            refId: intro.id,
          });
        }
        if (user?.contact.email && user.optedIn) {
          await queueOutbox(env, {
            to: user.contact.email,
            subject: `Connie — both sides said yes: ${agent?.name ?? 'agent'}`,
            body: mail.userBody,
            kind: 'intro-accepted',
            refId: intro.id,
          });
        }
      }
      return json({ ok: true, intro: publicIntroView(updated, agent, user) });
    }
    return err('conflict: intro changed under us, retry the accept', 409);
  }
  if (parts[0] === 'intros' && method === 'POST' && parts.length === 3 && parts[2] === 'decline') {
    const body = await readBody<{ side?: Side }>(request);
    if (body?.side !== 'agent' && body?.side !== 'user') return err('side must be "agent" or "user"', 400);
    for (let attempt = 0; attempt < 3; attempt++) {
      const intro = await kvGet<Intro>(env, `intro:${parts[1]}`);
      if (!intro) return err('unknown intro', 404);
      if (intro.status === 'accepted' || intro.status === 'handed-off') return err(`intro is ${intro.status}`, 409);
      const parent = intro.headDigest;
      const updated: Intro = { ...intro, status: 'declined', updatedAt: new Date().toISOString() };
      const { envelope, headDigest } = await appendReceipt(
        {
          receiptType: 'intro.declined',
          input: { introId: intro.id, side: body.side },
          output: { status: 'declined' },
          actor: { id: body.side === 'agent' ? intro.agentId : intro.userId, role: body.side },
          artifactType: 'dreamconnect.intro',
          host: hostOf(env, request),
        },
        parent,
      );
      await storeEnvelope(env, envelope);
      updated.headDigest = headDigest;
      updated.envelopeDigests = [...intro.envelopeDigests, envelope.envelopeDigest];
      if (!(await guardSaveIntro(env, updated, parent))) {
        await sleep(400 * (attempt + 1));
        continue;
      }
      await bumpStats(env, 'declined');
      return json({ ok: true, intro: { id: updated.id, status: updated.status } });
    }
    return err('conflict: intro changed under us, retry the decline', 409);
  }
  if (parts[0] === 'intros' && method === 'POST' && parts.length === 3 && parts[2] === 'handoff') {
    const body = await readBody<{ target?: 'dreamterms' | 'dreamclose' }>(request);
    if (body?.target !== 'dreamterms' && body?.target !== 'dreamclose') {
      return err('target must be "dreamterms" or "dreamclose"', 400);
    }
    // The accept's write can lag behind its own response in KV (observed
    // live: handoff read 'proposed' seconds after the accept returned
    // 'accepted'). Re-read with backoff until the intro shows accepted.
    let intro0: Intro | null = null;
    for (let attempt = 0; attempt < 4; attempt++) {
      intro0 = await kvGet<Intro>(env, `intro:${parts[1]}`);
      if (!intro0) return err('unknown intro', 404);
      if (intro0.status === 'accepted') break;
      if (attempt < 3) await sleep(700 * (attempt + 1));
    }
    if (!intro0 || intro0.status !== 'accepted') {
      return err(`handoff needs an accepted intro (status is ${intro0?.status ?? 'unknown'}) — the accept may still be propagating, retry in a few seconds`, 409);
    }
    const agent0 = await kvGet<AgentProfile>(env, `agent:${intro0.agentId}`);
    const user0 = await kvGet<UserProfile>(env, `user:${intro0.userId}`);
    if (!agent0 || !user0) return err('intro references a missing principal', 500);
    const payload = handoffPayload(intro0, agent0, user0, body.target);
    // Remote call happens once, outside the retry loop — a retry must not
    // re-POST the handoff to the sibling service.
    // Transport precedence:
    //   1) Cloudflare Service Binding (zero Error 1042 / workers.dev hop)
    //   2) Custom-domain HTTPS URL (non-*.workers.dev)
    //   3) Fail closed if unconfigured or *.workers.dev without Service Binding
    const serviceBinding = body.target === 'dreamterms' ? env.DREAMTERMS_SERVICE : env.DREAMCLOSE_SERVICE;
    const remoteBase = body.target === 'dreamterms' ? env.DREAMTERMS_URL : env.DREAMCLOSE_URL;
    const inboundKey = env.INBOUND_API_KEY?.trim();
    if (!inboundKey) {
      return err('auth-not-configured: INBOUND_API_KEY required for sibling handoff', 503);
    }

    let remote = 'not-configured';
    let remoteOk = false;
    if (serviceBinding) {
      try {
        const r = await serviceBinding.fetch(`https://${body.target}.internal/handoff`, {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            authorization: `Bearer ${inboundKey}`,
          },
          body: JSON.stringify(payload),
        });
        remote = `service-binding:http-${r.status}`;
        remoteOk = r.ok;
      } catch (e) {
        remote = `service-binding:failed: ${e instanceof Error ? e.message : 'unknown'}`;
      }
    } else if (remoteBase) {
      if (isWorkersDevUrl(remoteBase)) {
        remote = 'blocked: cloudflare-1042-workers-dev-disallowed';
      } else {
        try {
          const r = await fetch(`${remoteBase.replace(/\/$/, '')}/handoff`, {
            method: 'POST',
            headers: {
              'content-type': 'application/json',
              authorization: `Bearer ${inboundKey}`,
            },
            body: JSON.stringify(payload),
            signal: AbortSignal.timeout(5000),
          });
          remote = `http-${r.status}`;
          remoteOk = r.ok;
        } catch (e) {
          remote = `failed: ${e instanceof Error ? e.message : 'unknown'}`;
        }
      }
    }

    for (let attempt = 0; attempt < 3; attempt++) {
      const intro = await kvGet<Intro>(env, `intro:${parts[1]}`);
      if (!intro) return err('unknown intro', 404);
      if (intro.status !== 'accepted') {
        // Propagation lag again — the accept landed but this read is stale.
        await sleep(700 * (attempt + 1));
        continue;
      }
      const parent = intro.headDigest;
      const { envelope, headDigest } = await appendReceipt(
        {
          receiptType: remoteOk ? 'intro.handoff' : 'intro.handoff_failed',
          input: { introId: intro.id, target: body.target },
          output: { payload, remote, remoteOk },
          actor: { id: 'dreamconnect', role: 'connector' },
          artifactType: 'dreamconnect.intro',
          host: hostOf(env, request),
        },
        parent,
      );
      await storeEnvelope(env, envelope);
      const updated: Intro = remoteOk
        ? {
            ...intro,
            handoff: { target: body.target, digest: envelope.envelopeDigest, at: new Date().toISOString(), remote },
            status: 'handed-off',
            updatedAt: new Date().toISOString(),
            headDigest,
            envelopeDigests: [...intro.envelopeDigests, envelope.envelopeDigest],
          }
        : {
            ...intro,
            updatedAt: new Date().toISOString(),
            headDigest,
            envelopeDigests: [...intro.envelopeDigests, envelope.envelopeDigest],
          };
      if (!(await guardSaveIntro(env, updated, parent))) {
        await sleep(400 * (attempt + 1));
        continue;
      }
      if (!remoteOk) {
        return json(
          {
            ok: false,
            error: remote.includes('1042') ? 'cloudflare-1042-workers-dev-disallowed' : 'remote-handoff-failed',
            remote,
            introStatus: updated.status,
            receiptDigest: envelope.envelopeDigest,
          },
          502,
        );
      }
      await bumpStats(env, 'handedOff');
      return json({ ok: true, handoff: updated.handoff });
    }
    return err('handoff did not land — retry in a few seconds (intro changed under us, or the accept is still propagating)', 409);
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

export { SingleWriter } from './single-writer.js';

export default {
  fetch: handleFetch,
  scheduled: handleScheduled,
};
