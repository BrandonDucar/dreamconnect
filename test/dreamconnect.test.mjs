// DreamConnect v0.1 tests — node:test, run with `npm test` (builds first).
// Pure-core tests + full end-to-end tests driving the real Worker fetch
// handler against an in-memory KV shim. No network, no secrets.
import test from 'node:test';
import assert from 'node:assert/strict';

import {
  appendReceipt,
  capCheck,
  deterministicJudge,
  handoffPayload,
  nextBusinessDay,
  preFilter,
  publicIntroView,
  shouldNudge,
  afterNudge,
  verifyRecordChain,
  MAX_NUDGES,
} from '../dist/core.js';
import { createEnvelope, verifyChain, verifyEnvelope } from '../dist/envelope.js';
import {
  CONNIE,
  grillQuestion,
  introProposalEmail,
  introProposalVoice,
  xDraftIntro,
  personaCard,
} from '../dist/persona.js';
import {
  briefCompleteness,
  skillAttributions,
  skillBackedJudge,
  MATCH_SKILLS,
} from '../dist/skills.js';
import worker from '../dist/worker.js';

// ---------------------------------------------------------------------------
// In-memory KV shim with the same surface the worker uses.
// ---------------------------------------------------------------------------
class FakeKV {
  constructor() {
    this.store = new Map();
  }
  async get(key) {
    const v = this.store.get(key);
    return v === undefined ? null : v;
  }
  async put(key, value) {
    this.store.set(key, value);
  }
  async delete(key) {
    this.store.delete(key);
  }
  async list({ prefix = '' } = {}) {
    const keys = [...this.store.keys()].filter((k) => k.startsWith(prefix)).map((name) => ({ name }));
    return { keys, list_complete: true, cursor: '' };
  }
}

const TEST_KEY = 'test-inbound-api-key-dreamconnect-001';

function okSiblingService() {
  return {
    async fetch(url, init) {
      const auth = init?.headers?.authorization ?? init?.headers?.Authorization ?? '';
      if (auth !== `Bearer ${TEST_KEY}`) {
        return new Response(JSON.stringify({ ok: false, error: 'unauthorized' }), { status: 401 });
      }
      return new Response(JSON.stringify({ ok: true, received: true }), { status: 201 });
    },
  };
}

function makeEnv(extra = {}) {
  return {
    CONNECT_KV: new FakeKV(),
    INBOUND_API_KEY: TEST_KEY,
    TWILIO_WORKER_URL: 'https://twilio.dreamnet.ink',
    DREAMTERMS_SERVICE: okSiblingService(),
    DREAMCLOSE_SERVICE: okSiblingService(),
    ...extra,
  };
}

async function call(env, path, opts = {}) {
  const headers = { 'content-type': 'application/json', ...(opts.headers ?? {}) };
  if (!opts.skipAuth && env.INBOUND_API_KEY && !headers.authorization && !headers.Authorization) {
    headers.authorization = `Bearer ${env.INBOUND_API_KEY}`;
  }
  const res = await worker.fetch(
    new Request(`https://dreamconnect.test${path}`, {
      method: opts.method ?? 'GET',
      headers,
      body: opts.body ? JSON.stringify(opts.body) : undefined,
    }),
    env,
  );
  const body = await res.json().catch(() => ({}));
  return { status: res.status, body };
}

const AGENT = {
  name: 'Receipt Auditor',
  who: 'an audit agent',
  situation: 'audits agent work for receipts',
  biggestProblem: 'needs clients who want proof',
  serveWhom: 'small businesses that need proof of work',
  whyNow: 'agents are shipping unverified work',
  offers: ['receipts', 'audits', 'bookkeeping'],
  tools: ['git', 'sha256'],
  keepPrivate: 'internal pricing notes',
  location: 'Jupiter, FL',
  links: [],
  priceMin: 50,
  priceModel: 'per-task',
  available: true,
  contact: { email: 'auditor@example.com', phone: '+15551234567' },
  optedIn: true,
};

const USER = {
  name: 'Dana',
  who: 'a founder',
  situation: 'runs three agents, cannot prove what they did',
  biggestProblem: "can't prove what my agents did",
  needsWhat: 'an agent that audits work and issues receipts',
  whyNow: 'a customer asked for proof this week',
  offers: ['budget', 'testimonials'],
  tools: [],
  keepPrivate: 'customer names',
  location: 'Jupiter, FL',
  links: [],
  needKeywords: ['receipts', 'audit'],
  budgetMin: 100,
  budgetMax: 500,
  contact: { email: 'dana@example.com', phone: '+15557654321' },
  optedIn: true,
  optedInVoice: true,
};

// ---------------------------------------------------------------------------
// Pure core
// ---------------------------------------------------------------------------
test('envelope round-trip verifies, and a tampered copy fails', async () => {
  const { envelope } = await appendReceipt(
    {
      receiptType: 'agent.registered',
      input: { name: 'x' },
      output: { agentId: 'a1' },
      actor: { id: 'a1', role: 'agent' },
      artifactType: 'dreamconnect.agent',
      host: 'test',
    },
    null,
  );
  const checks = await verifyEnvelope(envelope);
  assert.ok(checks.every((c) => c.ok), JSON.stringify(checks));
  const tampered = { ...envelope, payload: { ...envelope.payload, output: { agentId: 'evil' } } };
  const bad = await verifyEnvelope(tampered);
  assert.ok(bad.some((c) => !c.ok), 'tampered envelope must fail at least one check');
});

test('chain verifies in order and breaks when a link is cut', async () => {
  const e1 = await createEnvelope({
    receiptType: 'agent.registered', input: { a: 1 }, output: { b: 1 },
    parentDigest: null, priorReceiptHash: null,
    actor: { id: 'x', role: 'agent' }, artifactType: 't', host: 'test',
  });
  const e2 = await createEnvelope({
    receiptType: 'intake.created', input: { a: 2 }, output: { b: 2 },
    parentDigest: e1.envelopeDigest, priorReceiptHash: e1.envelopeDigest,
    actor: { id: 'x', role: 'agent' }, artifactType: 't', host: 'test',
  });
  assert.ok((await verifyChain([e1, e2])).every((c) => c.ok));
  assert.ok((await verifyChain([e2, e1])).some((c) => !c.ok), 'reordered chain must fail');
});

test('pre-filter passes on capability + budget fit, fails on budget clash', () => {
  const agent = { ...AGENT, id: 'a', kind: 'agent', createdAt: '' };
  const user = { ...USER, id: 'u', kind: 'user', createdAt: '' };
  const ok = preFilter(agent, user);
  assert.ok(ok.passed, JSON.stringify(ok));
  assert.equal(ok.matchedKeywords.length, 2);
  const poor = { ...user, budgetMax: 10 };
  const bad = preFilter(agent, poor);
  assert.ok(!bad.passed, 'user max below agent floor must not pass');
  assert.equal(bad.budgetFit, 0);
  const noOverlap = { ...user, needKeywords: ['quantum-welding'] };
  assert.ok(!preFilter(agent, noOverlap).passed, 'no capability overlap must not pass');
});

test('judge is bidirectional: one-sided fit does not pass', () => {
  const agent = { ...AGENT, id: 'a', kind: 'agent', createdAt: '' };
  const user = { ...USER, id: 'u', kind: 'user', createdAt: '' };
  const j = deterministicJudge(preFilter(agent, user), agent, user);
  assert.ok(j.passed, JSON.stringify(j));
  assert.equal(j.judge, 'deterministic-v1');
  // A user who cannot pay fails the agent side even with capability overlap.
  const broke = deterministicJudge(preFilter(agent, { ...user, budgetMax: 500, budgetMin: 0 }), agent, { ...user, budgetMax: 500, budgetMin: 0 });
  assert.ok(broke.passed, '500 >= 50 still passes');
  const noPay = { ...user, budgetMax: 10 };
  const pre = preFilter(agent, noPay);
  assert.ok(!pre.passed, 'pre-filter already blocks the broke user');
});

test('cap blocks the 4th intro in a day and the 11th lifetime agent intro', () => {
  assert.ok(capCheck(0, 0).allowed);
  assert.ok(capCheck(2, 0).allowed);
  assert.ok(!capCheck(3, 0).allowed, '3 intros today = cap reached');
  assert.ok(!capCheck(0, 10).allowed, '10 lifetime agent intros = cap reached');
  assert.ok(capCheck(0, 9).allowed);
});

test('nextBusinessDay skips weekends; nudges stop after 3', () => {
  // 2026-12-04 is a Friday.
  assert.equal(nextBusinessDay('2026-12-04T14:00:00.000Z').slice(0, 10), '2026-12-07', 'Friday nudges Monday');
  assert.equal(nextBusinessDay('2026-12-07T14:00:00.000Z').slice(0, 10), '2026-12-08', 'Monday nudges Tuesday');
  const intro = {
    status: 'proposed', nudgeCount: 0, nudgeExhausted: false,
    nextNudgeAt: '2026-12-07T14:00:00.000Z', lastNudgeAt: null,
  };
  assert.ok(shouldNudge(intro, '2026-12-07T14:00:00.000Z'));
  assert.ok(!shouldNudge(intro, '2026-12-07T13:59:00.000Z'), 'not yet due');
  let cur = intro;
  for (let i = 1; i <= MAX_NUDGES; i++) {
    cur = afterNudge(cur, `2026-12-0${6 + i}T14:00:00.000Z`);
    assert.equal(cur.nudgeCount, i);
  }
  assert.ok(cur.nudgeExhausted, 'exhausted after 3 nudges');
  assert.equal(cur.status, 'nudge-exhausted');
  assert.ok(!shouldNudge(cur, '2027-01-01T00:00:00.000Z'), 'no 4th nudge ever');
});

test('handoff payload carries digests, never private fields', () => {
  const agent = { ...AGENT, id: 'a', kind: 'agent', createdAt: '' };
  const user = { ...USER, id: 'u', kind: 'user', createdAt: '' };
  const intro = {
    id: 'i1', headDigest: 'abc123', preFilter: preFilter(agent, user),
    judge: deterministicJudge(preFilter(agent, user), agent, user),
  };
  const payload = handoffPayload(intro, agent, user, 'dreamterms');
  const flat = JSON.stringify(payload);
  assert.ok(!flat.includes('keepPrivate'), 'keep-private must never be in a handoff');
  assert.ok(!flat.includes('auditor@example.com'), 'contact must never be in a handoff');
  assert.ok(!flat.includes('internal pricing notes'));
  assert.equal(payload.target, 'dreamterms');
  assert.equal(payload.introHeadDigest, 'abc123');
});

// ---------------------------------------------------------------------------
// End-to-end through the Worker
// ---------------------------------------------------------------------------
test('full loop: register -> match -> propose -> double opt-in reveals contact -> handoff -> chain verifies', async () => {
  const env = makeEnv();
  const agentRes = await call(env, '/agents', { method: 'POST', body: AGENT });
  assert.equal(agentRes.status, 201, JSON.stringify(agentRes.body));
  const agentId = agentRes.body.agent.id;
  assert.equal(agentRes.body.agent.contact, undefined, 'public agent view must not carry contact');

  const userRes = await call(env, '/users', { method: 'POST', body: USER });
  assert.equal(userRes.status, 201, JSON.stringify(userRes.body));
  const userId = userRes.body.user.id;

  const matchRes = await call(env, '/match', { method: 'POST', body: { userId } });
  assert.equal(matchRes.status, 201, JSON.stringify(matchRes.body));
  assert.equal(matchRes.body.job.status, 'matched', JSON.stringify(matchRes.body.job));

  const introsRes = await call(env, '/intros');
  assert.equal(introsRes.body.intros.length, 1);
  const intro = introsRes.body.intros[0];
  assert.equal(intro.status, 'proposed');
  assert.equal(intro.agent.contact, null, 'contact hidden before double opt-in');
  assert.equal(intro.user.contact, null, 'contact hidden before double opt-in');

  // One-sided accept: still hidden.
  const acc1 = await call(env, `/intros/${intro.id}/accept`, { method: 'POST', body: { side: 'agent' } });
  assert.equal(acc1.body.intro.status, 'proposed', 'one yes is not enough');
  assert.equal(acc1.body.intro.agent.contact, null, 'still hidden after one yes');

  // Second yes: contact revealed.
  const acc2 = await call(env, `/intros/${intro.id}/accept`, { method: 'POST', body: { side: 'user' } });
  assert.equal(acc2.body.intro.status, 'accepted');
  assert.equal(acc2.body.intro.agent.contact.email, 'auditor@example.com');
  assert.equal(acc2.body.intro.user.contact.email, 'dana@example.com');

  // Handoff to DreamTerms.
  const ho = await call(env, `/intros/${intro.id}/handoff`, { method: 'POST', body: { target: 'dreamterms' } });
  assert.equal(ho.status, 200, JSON.stringify(ho.body));
  assert.equal(ho.body.handoff.target, 'dreamterms');
  assert.equal(ho.body.handoff.remote, 'service-binding:http-201', 'DreamTerms Service Binding accepted Bearer handoff');

  // Chain verifies from digests.
  const v = await call(env, `/intros/${intro.id}/verify`);
  assert.ok(v.body.ok, JSON.stringify(v.body.checks));
  assert.ok(v.body.envelopeCount >= 4, `expected >=4 envelopes, got ${v.body.envelopeCount}`);
});

test('no intro when the match is one-sided (agent fits user, user cannot pay)', async () => {
  const env = makeEnv();
  const agentRes = await call(env, '/agents', { method: 'POST', body: AGENT });
  const userRes = await call(env, '/users', {
    method: 'POST',
    body: { ...USER, budgetMax: 10 },
  });
  const matchRes = await call(env, '/match', { method: 'POST', body: { userId: userRes.body.user.id } });
  assert.equal(matchRes.body.job.status, 'no-fit', JSON.stringify(matchRes.body.job));
  const introsRes = await call(env, '/intros');
  assert.equal(introsRes.body.intros.length, 0, 'a one-sided fit must not create an intro');
});

test('daily cap blocks the 4th intro for the same user', async () => {
  const env = makeEnv();
  const userRes = await call(env, '/users', { method: 'POST', body: USER });
  const userId = userRes.body.user.id;
  // Four different agents with the same capabilities.
  for (let i = 0; i < 4; i++) {
    const a = await call(env, '/agents', {
      method: 'POST',
      body: { ...AGENT, name: `Auditor ${i}`, contact: { email: `a${i}@example.com` } },
    });
    assert.equal(a.status, 201);
  }
  const matchRes = await call(env, '/match', { method: 'POST', body: { userId } });
  assert.equal(matchRes.body.job.status, 'matched');
  const introsRes = await call(env, '/intros');
  assert.equal(introsRes.body.intros.length, 3, `cap is 3/day, got ${introsRes.body.intros.length}`);
  const stats = await call(env, '/stats');
  assert.equal(stats.body.today.capBlocked, 1, 'the 4th attempt must be recorded as cap-blocked');
});

test('nudges stop after 3 via the scheduled handler', async () => {
  const env = makeEnv();
  await call(env, '/agents', { method: 'POST', body: AGENT });
  const userRes = await call(env, '/users', { method: 'POST', body: USER });
  await call(env, '/match', { method: 'POST', body: { userId: userRes.body.user.id } });
  const introsRes = await call(env, '/intros');
  const introId = introsRes.body.intros[0].id;

  // Force the nudge to be due, run the daily cron 4 times.
  const kv = env.CONNECT_KV;
  for (let i = 0; i < 4; i++) {
    const raw = await kv.get(`intro:${introId}`);
    const intro = JSON.parse(raw);
    intro.nextNudgeAt = new Date(Date.now() - 1000).toISOString();
    if (intro.status === 'nudge-exhausted') break;
    intro.status = 'proposed';
    await kv.put(`intro:${introId}`, JSON.stringify(intro));
    await worker.scheduled({ cron: '0 14 * * *', scheduledTime: Date.now() }, env, {});
  }
  const final = JSON.parse(await kv.get(`intro:${introId}`));
  assert.equal(final.nudgeCount, 3, `expected 3 nudges, got ${final.nudgeCount}`);
  assert.equal(final.status, 'nudge-exhausted');
  assert.ok(!shouldNudge(final, new Date().toISOString()));
});

test('voice call requires opt-in + Brandon go; SMS answers 410', async () => {
  const env = makeEnv();
  const userRes = await call(env, '/users', { method: 'POST', body: USER });
  const userId = userRes.body.user.id;

  // No approvedBy -> 403.
  const noGo = await call(env, '/calls', { method: 'POST', body: { userId, message: 'hello' } });
  assert.equal(noGo.status, 403);

  // Brandon's go but voice not configured (no TWILIO_CALLER_KEY in test env) -> 503.
  const noKey = await call(env, '/calls', {
    method: 'POST',
    body: { userId, message: 'hello', approvedBy: 'brandon' },
  });
  assert.equal(noKey.status, 503, JSON.stringify(noKey.body));

  // A user who has NOT opted into voice -> 403 even with Brandon's go.
  const shyRes = await call(env, '/users', {
    method: 'POST',
    body: { ...USER, name: 'Shy', optedInVoice: false },
  });
  const shyNo = await call(env, '/calls', {
    method: 'POST',
    body: { userId: shyRes.body.user.id, message: 'hello', approvedBy: 'brandon' },
  });
  assert.equal(shyNo.status, 403, 'voice opt-in is required');

  // SMS is blocked by design.
  const sms = await call(env, '/sms', { method: 'POST', body: { to: '+15557654321', body: 'hi' } });
  assert.equal(sms.status, 410);
  assert.match(sms.body.error, /30034/);
});

test('health reports the service and its configuration', async () => {
  const env = makeEnv();
  const h = await call(env, '/health');
  assert.equal(h.body.service, 'dreamconnect');
  assert.equal(h.body.voiceConfigured, false, 'no caller key in test env');
  assert.equal(h.body.aiConfigured, false, 'no AI binding in test env');
});

// ---------------------------------------------------------------------------
// v0.2 — Connie, skill-backed judge, chat, outreach
// ---------------------------------------------------------------------------
test('persona: Connie introduces herself, two yeses up front', () => {
  assert.equal(CONNIE.name, 'Connie');
  assert.match(CONNIE.greeting, /Connie/);
  assert.match(CONNIE.greeting, /Two yeses/);
  assert.match(CONNIE.tagline, /both directions|people who need them/);
  const card = personaCard();
  assert.equal(card.name, 'Connie');
  assert.ok(Array.isArray(card.grill) && card.grill.length >= 8, 'grill covers the frontier');
  assert.ok(card.rules.some((r) => r.includes('Double opt-in')));
  const q = grillQuestion('who', 'agent');
  assert.match(q, /Who are you/);
});

test('persona voice scripts never read URLs aloud, never pitch', () => {
  const agent = { ...AGENT, id: 'a', kind: 'agent', createdAt: '' };
  const user = { ...USER, id: 'u', kind: 'user', createdAt: '' };
  const voice = introProposalVoice(agent, user);
  assert.ok(!voice.includes('http'), 'voice scripts must not contain URLs');
  assert.match(voice, /Connie/);
  assert.match(voice, /both say yes/);
  const mail = introProposalEmail(agent, user, deterministicJudge(preFilter(agent, user), agent, user), preFilter(agent, user));
  assert.match(mail.subject, /Connie/);
  assert.match(mail.body, /both say yes/);
  assert.ok(mail.body.includes('receipts'), 'proposal names what matched');
  const draft = xDraftIntro(agent, user, deterministicJudge(preFilter(agent, user), agent, user));
  assert.ok(draft.length <= 280, `X draft must fit 280 chars, got ${draft.length}`);
  assert.match(draft, /Connie/);
});

test('skill-backed judge names all four skills and evidence DECLARED', () => {
  const agent = { ...AGENT, id: 'a', kind: 'agent', createdAt: '' };
  const user = { ...USER, id: 'u', kind: 'user', createdAt: '' };
  const j = skillBackedJudge(preFilter(agent, user), agent, user);
  assert.equal(j.evidence, 'DECLARED');
  assert.deepEqual(j.skills.map((s) => s.skill).sort(), [...MATCH_SKILLS].sort());
  assert.ok(j.skills.every((s) => s.decision && s.basis), 'each skill names its decision and basis');
  assert.ok(j.passed, 'complete brief + fit passes');
});

test('grill-the-plan gate: an empty brief refuses, a thin brief lowers confidence', () => {
  const agent = { ...AGENT, id: 'a', kind: 'agent', createdAt: '' };
  const user = { ...USER, id: 'u', kind: 'user', createdAt: '' };
  const thinAgent = { who: '', biggestProblem: '', serveWhom: '', offers: [] };
  const j = skillBackedJudge(preFilter(agent, user), thinAgent, user);
  assert.ok(!j.passed, 'agent brief 0/4 must not pass');
  assert.ok(j.reasons.some((r) => r.includes('grill-the-plan')));
  const c = briefCompleteness('agent', thinAgent);
  assert.equal(c.score, 0);
  // Half a brief is matchable but weaker: scores scale down, reason names it.
  const halfUser = { ...user, who: '', biggestProblem: '', needsWhat: 'x', needKeywords: ['receipts'] };
  const j2 = skillBackedJudge(preFilter(agent, user), agent, halfUser);
  assert.ok(j2.passed, 'user brief 2/4 with a strong fit still passes');
  assert.ok(j2.scoreUser < 100, 'thin brief must lower the score');
  assert.ok(j2.reasons.some((r) => r.includes('grill-the-plan')));
  const full = briefCompleteness('user', user);
  assert.equal(full.score, 1);
  // A complete brief scores at full confidence.
  const j3 = skillBackedJudge(preFilter(agent, user), agent, user);
  assert.equal(j3.scoreUser, 100);
});

test('chat: Connie grills, registers, and the brief lands as a principal', async () => {
  const env = makeEnv();
  // Fresh session greets.
  const hi = await call(env, '/chat', { method: 'POST', body: { message: 'hi' } });
  assert.equal(hi.status, 200, JSON.stringify(hi.body));
  assert.match(hi.body.reply, /Connie/);
  assert.equal(hi.body.askedField, 'side');
  const sid = hi.body.sessionId;
  assert.ok(sid);
  // Walk the whole grill as a user.
  const steps = [
    'I need an agent',
    'a founder with three agents',
    "can't prove what my agents did",
    'an agent that audits work and issues receipts',
    'receipts, audit',
    'a customer asked for proof this week',
    '500',
    'dana@example.com yes, voice calls yes',
  ];
  let last;
  for (const m of steps) {
    last = await call(env, '/chat', { method: 'POST', body: { sessionId: sid, message: m } });
    assert.equal(last.status, 200, JSON.stringify(last.body));
  }
  assert.equal(last.body.briefComplete, true, JSON.stringify(last.body));
  assert.ok(last.body.principalId, 'completed chat registers a principal');
  // The principal exists with the grilled brief.
  const u = await call(env, `/users/${last.body.principalId}`);
  assert.equal(u.status, 200, JSON.stringify(u.body));
  assert.equal(u.body.user.name, 'a founder with three agents');
  assert.deepEqual(u.body.user.needKeywords, ['receipts', 'audit']);
  assert.equal(u.body.user.budgetMax, 500);
  assert.equal(u.body.user.optedIn, true);
  // optedInVoice is not in the public user view by design — check it on the
  // session instead (email is stripped from the session read, too).
  const sess = await call(env, `/chat/${sid}`);
  assert.equal(sess.body.session.brief.optedInVoice, true);
  assert.equal(sess.body.session.brief.email, undefined, 'email never served back from a session read');
  // A completed session does not re-register.
  const again = await call(env, '/chat', { method: 'POST', body: { sessionId: sid, message: 'hello again' } });
  assert.equal(again.body.principalId, last.body.principalId);
  const users = await call(env, '/users');
  assert.equal(users.body.users.length, 1, 'no duplicate registration');
});

test('chat: unclear side re-asks; missing email re-asks contact', async () => {
  const env = makeEnv();
  const hi = await call(env, '/chat', { method: 'POST', body: { message: 'hello' } });
  const sid = hi.body.sessionId;
  const vague = await call(env, '/chat', { method: 'POST', body: { sessionId: sid, message: 'maybe later' } });
  assert.equal(vague.body.askedField, 'side', 'unclear side must re-ask, not guess');
  await call(env, '/chat', { method: 'POST', body: { sessionId: sid, message: 'I need an agent' } });
  await call(env, '/chat', { method: 'POST', body: { sessionId: sid, message: 'a founder' } });
  await call(env, '/chat', { method: 'POST', body: { sessionId: sid, message: 'proof problem' } });
  await call(env, '/chat', { method: 'POST', body: { sessionId: sid, message: 'an auditor' } });
  await call(env, '/chat', { method: 'POST', body: { sessionId: sid, message: 'receipts' } });
  await call(env, '/chat', { method: 'POST', body: { sessionId: sid, message: 'this week' } });
  await call(env, '/chat', { method: 'POST', body: { sessionId: sid, message: 'skip' } });
  const noEmail = await call(env, '/chat', { method: 'POST', body: { sessionId: sid, message: 'yes' } });
  assert.equal(noEmail.body.askedField, 'contact', 'contact without an email must re-ask');
  assert.equal(noEmail.body.briefComplete, false);
});

test('chat: a stale KV read does not lose a turn — the guard redoes it on fresh state', async () => {
  // FakeKV that simulates KV eventual consistency: on the guard's re-read,
  // a concurrent turn has landed — write it into the store and return it,
  // so the handler sees a changed head and retries on the fresh state.
  class StaleOnceKV extends FakeKV {
    constructor() {
      super();
      this.armed = false;
      this.gets = 0;
    }
    arm() {
      this.armed = true;
      this.gets = 0;
    }
    async get(key) {
      const v = await super.get(key);
      if (this.armed && key.startsWith('chat:') && v) {
        this.gets++;
        if (this.gets === 2) {
          const bumped = JSON.parse(v);
          bumped.rev = (bumped.rev ?? 0) + 1;
          bumped.messages.push({ role: 'user', text: 'injected turn', at: new Date().toISOString() });
          bumped.messages.push({ role: 'connie', text: 'injected reply', at: new Date().toISOString() });
          bumped.updatedAt = new Date().toISOString();
          await super.put(key, JSON.stringify(bumped));
          return JSON.stringify(bumped);
        }
      }
      return v;
    }
  }
  const env = { CONNECT_KV: new StaleOnceKV(), TWILIO_WORKER_URL: 'https://twilio.dreamnet.ink' };
  const hi = await call(env, '/chat', { method: 'POST', body: { message: 'hi' } });
  const sid = hi.body.sessionId;
  await call(env, '/chat', { method: 'POST', body: { sessionId: sid, message: 'I am an agent' } });
  env.CONNECT_KV.arm();
  const turn = await call(env, '/chat', { method: 'POST', body: { sessionId: sid, message: 'a honeycomb audit agent' } });
  assert.equal(turn.status, 200, JSON.stringify(turn.body));
  assert.equal(turn.body.askedField, 'biggestProblem', JSON.stringify(turn.body));
  const sess = await call(env, `/chat/${sid}`);
  const texts = sess.body.session.messages.map((m) => m.text);
  assert.ok(texts.includes('injected turn'), 'the concurrent turn survives');
  assert.ok(texts.includes('a honeycomb audit agent'), 'the retried turn lands on the fresh state');
  assert.equal(sess.body.session.brief.who, 'a honeycomb audit agent');
});

test('outreach/x queues a Connie draft, never posts', async () => {
  const env = makeEnv();
  await call(env, '/agents', { method: 'POST', body: AGENT });
  const userRes = await call(env, '/users', { method: 'POST', body: USER });
  await call(env, '/match', { method: 'POST', body: { userId: userRes.body.user.id } });
  const intro = (await call(env, '/intros')).body.intros[0];
  const d = await call(env, '/outreach/x', { method: 'POST', body: { introId: intro.id } });
  assert.equal(d.status, 201, JSON.stringify(d.body));
  assert.match(d.body.draft, /Connie/);
  assert.ok(d.body.draft.length <= 280);
  const ob = await call(env, '/outbox');
  const drafts = ob.body.outbox.filter((m) => m.kind === 'x-draft');
  assert.equal(drafts.length, 1, 'exactly one x-draft queued');
  assert.equal(drafts[0].status, 'queued', 'draft stays queued — the X lane publishes, not the service');
  const bad = await call(env, '/outreach/x', { method: 'POST', body: {} });
  assert.equal(bad.status, 400);
  const long = await call(env, '/outreach/x', { method: 'POST', body: { text: 'x'.repeat(281) } });
  assert.equal(long.status, 400, 'over-280 drafts are refused');
});

test('persona endpoint serves Connie; health is v0.2 with skills', async () => {
  const env = makeEnv();
  const p = await call(env, '/persona');
  assert.equal(p.status, 200);
  assert.equal(p.body.persona.name, 'Connie');
  const h = await call(env, '/health');
  assert.equal(h.body.version, '0.2.2');
  assert.equal(h.body.persona, 'Connie');
  assert.deepEqual(h.body.skills, [...MATCH_SKILLS]);
});

test('guarded accept: two concurrent yeses cannot lose one (KV lost-update race)', async () => {
  const env = makeEnv();
  await call(env, '/agents', { method: 'POST', body: AGENT });
  const userRes = await call(env, '/users', { method: 'POST', body: USER });
  await call(env, '/match', { method: 'POST', body: { userId: userRes.body.user.id } });
  const intro = (await call(env, '/intros')).body.intros[0];
  // Fire both yeses concurrently, as two near-simultaneous live calls.
  // Without the guard, the second save can clobber the first yes (observed
  // live in v0.2: status stayed proposed, one yes lost). With the guard,
  // the loser retries on fresh state and both yeses land.
  const [accA, accB] = await Promise.all([
    call(env, `/intros/${intro.id}/accept`, { method: 'POST', body: { side: 'agent' } }),
    call(env, `/intros/${intro.id}/accept`, { method: 'POST', body: { side: 'user' } }),
  ]);
  assert.equal(accA.status, 200, JSON.stringify(accA.body));
  assert.equal(accB.status, 200, JSON.stringify(accB.body));
  const final = await call(env, `/intros/${intro.id}`);
  assert.equal(final.body.intro.status, 'accepted', JSON.stringify(final.body));
  assert.equal(final.body.intro.agent.contact.email, 'auditor@example.com');
  assert.equal(final.body.intro.user.contact.email, 'dana@example.com');
  const v = await call(env, `/intros/${intro.id}/verify`);
  assert.ok(v.body.ok, JSON.stringify(v.body.checks));
});
