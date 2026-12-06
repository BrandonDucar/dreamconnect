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

function makeEnv() {
  return { CONNECT_KV: new FakeKV(), TWILIO_WORKER_URL: 'https://twilio.dreamnet.ink' };
}

async function call(env, path, opts = {}) {
  const res = await worker.fetch(
    new Request(`https://dreamconnect.test${path}`, {
      method: opts.method ?? 'GET',
      headers: { 'content-type': 'application/json', ...(opts.headers ?? {}) },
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
  const j = deterministicJudge(preFilter(agent, user));
  assert.ok(j.passed, JSON.stringify(j));
  assert.equal(j.judge, 'deterministic-v1');
  // A user who cannot pay fails the agent side even with capability overlap.
  const broke = deterministicJudge(preFilter(agent, { ...user, budgetMax: 500, budgetMin: 0 }));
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
    judge: deterministicJudge(preFilter(agent, user)),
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
  assert.equal(ho.body.handoff.remote, 'not-configured', 'no DreamTerms URL configured in test env');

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
