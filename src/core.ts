// DreamConnect v0.1 — pure core: profiles, matching, caps, nudges, views.
// Boardy mechanisms applied (see research report
// ~/workspace/research_notes/how-boardy-stays-persistent-at-scale-20261206-0423/report.md):
//  1. One shared principal — a single DreamConnect identity; state lives in KV,
//     not in a live session.
//  2. Structured profiles + retrieval — every side is distilled into Boardy's
//     10-part brief (who / situation / biggest problem / who-what to meet and
//     why / why now / what they offer / tools / keep-private / location / links),
//     matched bidirectionally. v0.1 retrieval is a deterministic
//     capability/keyword pre-filter; embeddings are a later step, NOT faked.
//  3. Double opt-in + quality gate — no intro moves without two yeses; outcomes
//     tracked daily (attempted / accepted / declined / no-show).
//  4. Async matching + scheduled nudges — matching is a background job (allowed
//     to take hours); nudges go next business day, up to 3 times, then stop.
//  5. Borrowed rails + email fallback — email via the outbox (queued; delivery
//     needs a configured webhook), voice via the Twilio worker, X via the
//     existing X lane (integration point documented, not built in v0.1).
//  6. Hard caps — 3 intros/day per user, 10 lifetime customer intros per agent.
//  7. Proactive outbound — new registrations trigger matching against the
//     waiting side; the connector messages first (opted-in only).
//
// No network, no clock reads inside the pure functions that take `now` as an
// argument — the worker passes it in. Nothing here calls an LLM: the judge is
// an injected interface; v0.1 ships a deterministic judge and the worker
// attempts Workers AI first, labelling the receipt with whichever judge ran.

import { createEnvelope, verifyChain, type Check, type Envelope, type ReceiptType } from './envelope.js';

// ---------------------------------------------------------------------------
// Caps (Boardy mechanism 6 — hard caps bound the queue from day one)
// ---------------------------------------------------------------------------
export const INTROS_PER_USER_PER_DAY = 3;
export const CUSTOMER_INTROS_PER_AGENT_LIFETIME = 10;
export const MAX_NUDGES = 3;

// ---------------------------------------------------------------------------
// Profiles — Boardy's 10-part brief, adapted for agents and users
// ---------------------------------------------------------------------------
export interface AgentProfile {
  id: string;
  kind: 'agent';
  name: string;
  // 10-part brief
  who: string;
  situation: string;
  biggestProblem: string; // what work the agent needs
  serveWhom: string; // who the agent should serve and why
  whyNow: string;
  offers: string[]; // capabilities
  tools: string[]; // stack
  keepPrivate: string; // NEVER served in any public view
  location: string;
  links: string[];
  // commercial
  priceMin: number | null;
  priceModel: string; // e.g. 'per-task', 'hourly', 'monthly', 'free'
  available: boolean;
  // contact — private until double opt-in
  contact: { email?: string; phone?: string; handle?: string };
  optedIn: boolean; // opted in to being contacted by the connector
  createdAt: string;
}

export interface UserProfile {
  id: string;
  kind: 'user';
  name: string;
  // 10-part brief
  who: string;
  situation: string;
  biggestProblem: string; // the job to be done
  needsWhat: string; // what agent they need and why
  whyNow: string;
  offers: string[]; // what the user brings (budget, data, access, referrals)
  tools: string[];
  keepPrivate: string; // NEVER served in any public view
  location: string;
  links: string[];
  // commercial
  needKeywords: string[];
  budgetMin: number | null;
  budgetMax: number | null;
  // contact — private until double opt-in
  contact: { email?: string; phone?: string; handle?: string };
  optedIn: boolean; // opted in to being contacted by the connector
  optedInVoice: boolean; // opted in to voice calls (Twilio) — separate consent
  createdAt: string;
}

export type Side = 'agent' | 'user';

export interface Intake {
  id: string;
  side: Side;
  principalId: string; // agent id or user id
  source: 'web' | 'email' | 'x' | 'voice' | 'api';
  brief: {
    who: string;
    situation: string;
    biggestProblem: string;
    meetWhom: string; // who/what to meet and why
    whyNow: string;
    offers: string[];
    tools: string[];
    keepPrivate: string;
    location: string;
    links: string[];
  };
  createdAt: string;
}

// ---------------------------------------------------------------------------
// Matching — deterministic pre-filter + judge (bidirectional)
// ---------------------------------------------------------------------------
export interface PreFilterResult {
  score: number; // 0..1
  capabilityCoverage: number; // matched keywords / needed keywords
  matchedKeywords: string[];
  budgetFit: 0 | 0.5 | 1; // 0 incompatible, 0.5 unknown, 1 compatible
  available: boolean;
  passed: boolean; // score >= threshold
  reasons: string[];
}

export const PREFILTER_THRESHOLD = 0.5;

const norm = (s: string) => s.trim().toLowerCase();

function keywordHit(need: string, capabilities: string[]): boolean {
  const n = norm(need);
  if (!n) return false;
  return capabilities.some((c) => {
    const cc = norm(c);
    return cc === n || cc.includes(n) || n.includes(cc);
  });
}

export function preFilter(agent: AgentProfile, user: UserProfile): PreFilterResult {
  const reasons: string[] = [];
  const needs = user.needKeywords.filter((k) => norm(k));
  const matched = needs.filter((k) => keywordHit(k, agent.offers));
  const capabilityCoverage = needs.length === 0 ? 0 : matched.length / needs.length;
  if (needs.length === 0) reasons.push('user stated no need keywords — coverage 0');
  else if (matched.length === 0) reasons.push('no capability overlap with stated needs');
  else reasons.push(`${matched.length}/${needs.length} need keywords covered: ${matched.join(', ')}`);

  let budgetFit: 0 | 0.5 | 1 = 0.5;
  if (user.budgetMax !== null && agent.priceMin !== null) {
    budgetFit = user.budgetMax >= agent.priceMin ? 1 : 0;
    reasons.push(
      budgetFit === 1
        ? `budget fits: user max $${user.budgetMax} >= agent min $${agent.priceMin}`
        : `budget incompatible: user max $${user.budgetMax} < agent min $${agent.priceMin}`,
    );
  } else {
    reasons.push('budget fit unknown (one side unstated)');
  }

  const available = agent.available;
  reasons.push(available ? 'agent available' : 'agent NOT available');

  const score = 0.6 * capabilityCoverage + 0.25 * budgetFit + 0.15 * (available ? 1 : 0);
  return {
    score,
    capabilityCoverage,
    matchedKeywords: matched,
    budgetFit,
    available,
    passed: score >= PREFILTER_THRESHOLD && budgetFit !== 0 && available,
    reasons,
  };
}

export interface JudgeResult {
  judge: 'workers-ai' | 'deterministic-v1';
  scoreAgent: number; // 0..100 — is this good FOR the agent?
  scoreUser: number; // 0..100 — is this good FOR the user?
  reasons: string[];
  passed: boolean; // BOTH scores >= 60 — bidirectional fit, Boardy mechanism 3
}

export const JUDGE_THRESHOLD = 60;

// Deterministic judge — the v0.1 judge. It scores from the same signals the
// pre-filter used, so it cannot invent a fit the pre-filter did not see.
// The worker attempts Workers AI first; whichever judge ran is recorded on
// the receipt. A deterministic judgement is labelled, never presented as LLM.
export function deterministicJudge(pre: PreFilterResult): JudgeResult {
  const base = Math.round(pre.score * 100);
  const scoreUser = Math.min(100, base);
  // The agent side cares about budget fit most: a user who cannot pay is a
  // bad match for the agent even when capabilities align.
  const scoreAgent = Math.min(100, Math.round(base * 0.6 + (pre.budgetFit === 1 ? 40 : pre.budgetFit === 0.5 ? 20 : 0)));
  const reasons = [...pre.reasons];
  if (pre.budgetFit === 0) reasons.push('agent side: user cannot meet the agent price floor');
  return {
    judge: 'deterministic-v1',
    scoreAgent,
    scoreUser,
    reasons,
    passed: scoreAgent >= JUDGE_THRESHOLD && scoreUser >= JUDGE_THRESHOLD,
  };
}

// ---------------------------------------------------------------------------
// Match jobs — matching is async by design (Boardy mechanism 4: a 17h budget,
// not a real-time chat). A job is created pending, run inline when possible,
// and re-run by the scheduled handler until done.
// ---------------------------------------------------------------------------
export type MatchJobStatus = 'pending' | 'matched' | 'no-fit' | 'failed';

export interface MatchJob {
  id: string;
  userId: string;
  agentId: string | null; // null = match this user against ALL agents
  status: MatchJobStatus;
  preFilter: PreFilterResult | null;
  judge: JudgeResult | null;
  introId: string | null;
  attempts: number;
  createdAt: string;
  updatedAt: string;
  headDigest: string | null;
  envelopeDigests: string[];
}

// ---------------------------------------------------------------------------
// Intros — double opt-in state machine (Boardy mechanism 3)
// ---------------------------------------------------------------------------
export type IntroStatus = 'proposed' | 'accepted' | 'declined' | 'handed-off' | 'nudge-exhausted';

export interface Intro {
  id: string;
  userId: string;
  agentId: string;
  matchJobId: string;
  status: IntroStatus;
  acceptedBy: { agent: boolean; user: boolean };
  preFilter: PreFilterResult;
  judge: JudgeResult;
  nudgeCount: number;
  lastNudgeAt: string | null;
  nextNudgeAt: string | null;
  nudgeExhausted: boolean;
  handoff: { target: 'dreamterms' | 'dreamclose'; digest: string; at: string; remote: string } | null;
  createdAt: string;
  updatedAt: string;
  headDigest: string | null;
  envelopeDigests: string[];
}

// Public view: contact and keep-private fields are NEVER included.
// Contact is revealed only after BOTH sides accept — enforced here, not by
// the caller: this function is the only public view of an intro.
export function publicIntroView(intro: Intro, agent: AgentProfile, user: UserProfile): Record<string, unknown> {
  const bothAccepted = intro.acceptedBy.agent && intro.acceptedBy.user;
  return {
    id: intro.id,
    status: intro.status,
    acceptedBy: intro.acceptedBy,
    agent: {
      id: agent.id,
      name: agent.name,
      offers: agent.offers,
      priceMin: agent.priceMin,
      priceModel: agent.priceModel,
      available: agent.available,
      location: agent.location,
      links: agent.links,
      contact: bothAccepted ? agent.contact : null,
    },
    user: {
      id: user.id,
      name: user.name,
      needKeywords: user.needKeywords,
      budgetMin: user.budgetMin,
      budgetMax: user.budgetMax,
      location: user.location,
      links: user.links,
      contact: bothAccepted ? user.contact : null,
    },
    scores: { preFilter: intro.preFilter.score, judgeAgent: intro.judge.scoreAgent, judgeUser: intro.judge.scoreUser },
    nudgeCount: intro.nudgeCount,
    nudgeExhausted: intro.nudgeExhausted,
    handoff: intro.handoff,
    createdAt: intro.createdAt,
    headDigest: intro.headDigest,
  };
}

export function publicAgentView(agent: AgentProfile): Record<string, unknown> {
  return {
    id: agent.id,
    name: agent.name,
    who: agent.who,
    situation: agent.situation,
    biggestProblem: agent.biggestProblem,
    serveWhom: agent.serveWhom,
    whyNow: agent.whyNow,
    offers: agent.offers,
    tools: agent.tools,
    location: agent.location,
    links: agent.links,
    priceMin: agent.priceMin,
    priceModel: agent.priceModel,
    available: agent.available,
    optedIn: agent.optedIn,
    createdAt: agent.createdAt,
  };
}

export function publicUserView(user: UserProfile): Record<string, unknown> {
  return {
    id: user.id,
    name: user.name,
    who: user.who,
    situation: user.situation,
    biggestProblem: user.biggestProblem,
    needsWhat: user.needsWhat,
    whyNow: user.whyNow,
    offers: user.offers,
    tools: user.tools,
    location: user.location,
    links: user.links,
    needKeywords: user.needKeywords,
    budgetMin: user.budgetMin,
    budgetMax: user.budgetMax,
    optedIn: user.optedIn,
    createdAt: user.createdAt,
  };
}

// ---------------------------------------------------------------------------
// Caps — pure checks against supplied counts (the worker reads KV)
// ---------------------------------------------------------------------------
export function capCheck(
  introsTodayForUser: number,
  lifetimeCustomerIntrosForAgent: number,
): { allowed: boolean; reason: string } {
  if (introsTodayForUser >= INTROS_PER_USER_PER_DAY) {
    return { allowed: false, reason: `user daily intro cap reached (${INTROS_PER_USER_PER_DAY}/day)` };
  }
  if (lifetimeCustomerIntrosForAgent >= CUSTOMER_INTROS_PER_AGENT_LIFETIME) {
    return { allowed: false, reason: `agent lifetime customer-intro cap reached (${CUSTOMER_INTROS_PER_AGENT_LIFETIME})` };
  }
  return { allowed: true, reason: 'within caps' };
}

// ---------------------------------------------------------------------------
// Nudges — next business day, up to 3, then stop (Boardy mechanism 4)
// ---------------------------------------------------------------------------
export function nextBusinessDay(fromIso: string): string {
  const d = new Date(fromIso);
  do {
    d.setUTCDate(d.getUTCDate() + 1);
  } while (d.getUTCDay() === 0 || d.getUTCDay() === 6);
  d.setUTCHours(14, 0, 0, 0); // 14:00 UTC nudge window
  return d.toISOString();
}

export function shouldNudge(intro: Intro, nowIso: string): boolean {
  if (intro.status !== 'proposed') return false;
  if (intro.nudgeExhausted) return false;
  if (intro.nudgeCount >= MAX_NUDGES) return false;
  if (!intro.nextNudgeAt) return false;
  return new Date(nowIso) >= new Date(intro.nextNudgeAt);
}

// After the 3rd nudge the intro is marked nudge-exhausted; the intro itself
// stays proposed (a human can still accept), but the connector stops chasing.
export function afterNudge(intro: Intro, nowIso: string): Intro {
  const count = intro.nudgeCount + 1;
  const exhausted = count >= MAX_NUDGES;
  return {
    ...intro,
    nudgeCount: count,
    lastNudgeAt: nowIso,
    nextNudgeAt: exhausted ? null : nextBusinessDay(nowIso),
    nudgeExhausted: exhausted,
    status: exhausted ? 'nudge-exhausted' : intro.status,
    updatedAt: nowIso,
  };
}

// ---------------------------------------------------------------------------
// Handoff payload — the connector's job ENDS at the intro + handoff.
// Terms go to DreamTerms, closing goes to DreamClose. The handoff carries
// the intro digest and the public facts, never private positions.
// ---------------------------------------------------------------------------
export function handoffPayload(
  intro: Intro,
  agent: AgentProfile,
  user: UserProfile,
  target: 'dreamterms' | 'dreamclose',
): Record<string, unknown> {
  return {
    product: 'dreamconnect',
    handoffVersion: 'dreamconnect.handoff.v1',
    target,
    introId: intro.id,
    introHeadDigest: intro.headDigest,
    agent: { id: agent.id, name: agent.name, offers: agent.offers, priceMin: agent.priceMin, priceModel: agent.priceModel },
    user: { id: user.id, name: user.name, needKeywords: user.needKeywords, budgetMin: user.budgetMin, budgetMax: user.budgetMax },
    scores: { preFilter: intro.preFilter.score, judgeAgent: intro.judge.scoreAgent, judgeUser: intro.judge.scoreUser },
  };
}

// ---------------------------------------------------------------------------
// Chain helpers — append an envelope to a record's chain
// ---------------------------------------------------------------------------
export async function appendReceipt(
  opts: {
    receiptType: ReceiptType;
    input: unknown;
    output: unknown;
    actor: { id: string; role: string };
    artifactType: string;
    host: string;
    payloadExtra?: Record<string, unknown>;
  },
  headDigest: string | null,
): Promise<{ envelope: Envelope; headDigest: string }> {
  const envelope = await createEnvelope({
    receiptType: opts.receiptType,
    input: opts.input,
    output: opts.output,
    parentDigest: headDigest,
    priorReceiptHash: headDigest,
    actor: opts.actor,
    artifactType: opts.artifactType,
    payloadExtra: opts.payloadExtra,
    host: opts.host,
  });
  return { envelope, headDigest: envelope.envelopeDigest };
}

export async function verifyRecordChain(envelopes: Envelope[]): Promise<Check[]> {
  return verifyChain(envelopes);
}

// Outcome stats shape (tracked daily, Boardy mechanism 3 control loop).
export interface DayStats {
  date: string; // YYYY-MM-DD
  attempted: number;
  proposed: number;
  accepted: number;
  declined: number;
  noShow: number;
  handedOff: number;
  capBlocked: number;
}

export function emptyDayStats(date: string): DayStats {
  return { date, attempted: 0, proposed: 0, accepted: 0, declined: 0, noShow: 0, handedOff: 0, capBlocked: 0 };
}
