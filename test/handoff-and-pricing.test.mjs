// Positive + Negative verification for DreamConnect v0.2.2:
// - Fail-closed INBOUND_API_KEY Bearer auth (503 when unset, 401 when wrong/missing)
// - Service Binding handoff to sibling DreamTerms/DreamClose with Bearer header
// - Cloudflare Error 1042 guard (*.workers.dev disallowed fail-closed)
// - Remote failure keeps intro.status === 'accepted' (never false-green 'handed-off')
// - Plain-language GET /pricing page (zero internal jargon)
import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../dist/worker.js';
import { resetAuthBucketsForTests } from '../dist/auth.js';

class FakeKV {
  constructor() { this.store = new Map(); }
  async get(k) { return this.store.has(k) ? this.store.get(k) : null; }
  async put(k, v) { this.store.set(k, v); }
  async delete(k) { this.store.delete(k); }
  async list({ prefix = '' } = {}) {
    return { keys: [...this.store.keys()].filter((k) => k.startsWith(prefix)).map((name) => ({ name })), list_complete: true, cursor: '' };
  }
}

const KEY = 'shared-key-dreamnet-v022';

async function req(env, path, opts = {}) {
  const headers = { 'content-type': 'application/json', ...(opts.headers ?? {}) };
  if (opts.bearer) headers.authorization = `Bearer ${opts.bearer}`;
  const res = await worker.fetch(
    new Request(`https://dreamconnect.test${path}`, {
      method: opts.method ?? 'GET',
      headers,
      body: opts.body ? JSON.stringify(opts.body) : undefined,
    }),
    env,
  );
  const text = await res.text();
  let json = null;
  try { json = JSON.parse(text); } catch {}
  return { status: res.status, text, json, contentType: res.headers.get('content-type') };
}

async function seedAcceptedIntro(env) {
  const agent = await req(env, '/agents', {
    method: 'POST',
    bearer: KEY,
    body: {
      name: 'Audit Agent',
      offers: ['receipts', 'audits'],
      priceMin: 100,
      optedIn: true,
      contact: { email: 'a@example.com' },
    },
  });
  assert.equal(agent.status, 201);
  const user = await req(env, '/users', {
    method: 'POST',
    bearer: KEY,
    body: {
      name: 'Local Buyer',
      needKeywords: ['receipts', 'audit'],
      budgetMin: 100,
      budgetMax: 500,
      optedIn: true,
      contact: { email: 'u@example.com' },
    },
  });
  assert.equal(user.status, 201);
  const match = await req(env, '/match', {
    method: 'POST',
    bearer: KEY,
    body: { userId: user.json.user.id, agentId: agent.json.agent.id },
  });
  assert.equal(match.status, 201);
  const introId = match.json.job.introId;
  assert.ok(introId, 'expected introId from match');
  const a1 = await req(env, `/intros/${introId}/accept`, { method: 'POST', bearer: KEY, body: { side: 'agent' } });
  assert.equal(a1.status, 200);
  const a2 = await req(env, `/intros/${introId}/accept`, { method: 'POST', bearer: KEY, body: { side: 'user' } });
  assert.equal(a2.status, 200);
  assert.equal(a2.json.intro.status, 'accepted');
  return introId;
}

test('GET /pricing serves plain-language HTML, inquiry links, skills pack, and honest $350 blueprint disclosure', async () => {
  const env = { CONNECT_KV: new FakeKV(), INBOUND_API_KEY: 'super-secret-never-render-in-html' };
  const res = await req(env, '/pricing');
  assert.equal(res.status, 200);
  assert.match(res.contentType || '', /text\/html/i);
  assert.match(res.text, /Starter Connect/);
  assert.match(res.text, /Full Pipeline Pilot/);
  assert.match(res.text, /Local Business Growth Desk/);
  assert.match(res.text, /href="\/"/);
  assert.ok(!res.text.includes('#contact?offer='), 'broken #contact?offer= links must be replaced');
  assert.match(res.text, /https:\/\/dreamnet\.ink\/inquiry\?offer=dreamconnect-pilot/);
  assert.match(res.text, /https:\/\/dreamnet\.ink\/inquiry\?offer=local-growth-desk/);
  assert.match(res.text, /dreamnet-skills-pack-v1/);
  assert.match(res.text, /\$0/);
  assert.match(res.text, /\$29/);
  assert.match(res.text, /\$99/);
  assert.match(res.text, /https:\/\/dreamnet\.ink\/inquiry\?offer=skills-pack-29/);
  assert.match(res.text, /https:\/\/dreamnet\.ink\/inquiry\?offer=skills-pack-99/);
  assert.match(res.text, /\$350 Motion Blueprint/);
  assert.match(res.text, /Florida/i);
  assert.match(res.text, /1 (?:active )?slot/i);
  assert.match(res.text, /email fit/i);
  const stripeLinks = res.text.match(/https:\/\/buy\.stripe\.com\/[A-Za-z0-9]+/g) ?? [];
  assert.deepEqual(stripeLinks, ['https://buy.stripe.com/6oUfZh66R3BE2TS7SHbQY03']);
  assert.ok(!res.text.includes(env.INBOUND_API_KEY), 'server secret must never leak into /pricing HTML');
  for (const forbidden of ['SuperSpine', 'GitRiver', 'Hopper', 'Cerberus', 'Jev', 'Farcaster']) {
    assert.ok(!res.text.includes(forbidden), `pricing page leaked internal term: ${forbidden}`);
  }
});

test('GET / serves Connie UI with /pricing nav, URL plan/offer priming, operator key bar, and zero secret leak', async () => {
  const secret = 'super-secret-never-render-in-root-html';
  const env = { CONNECT_KV: new FakeKV(), INBOUND_API_KEY: secret };
  const res = await req(env, '/');
  assert.equal(res.status, 200);
  assert.match(res.contentType || '', /text\/html/i);
  assert.match(res.text, /href="\/pricing"/);
  assert.match(res.text, /URLSearchParams/);
  assert.match(res.text, /op-api-key/);
  assert.match(res.text, /sessionStorage/);
  assert.match(res.text, /\/demo\/match/);
  assert.ok(!res.text.includes('#contact?offer='), 'UI must not carry broken #contact?offer= links');
  assert.ok(!res.text.includes(secret), 'server INBOUND_API_KEY must never leak into / HTML');
});

test('NEGATIVE: /agents and /match fail closed 503 when INBOUND_API_KEY is unset', async () => {
  resetAuthBucketsForTests();
  const env = { CONNECT_KV: new FakeKV() };
  const health = await req(env, '/health');
  assert.equal(health.status, 200);
  assert.equal(health.json.authConfigured, false);

  const postAgent = await req(env, '/agents', {
    method: 'POST',
    body: { name: 'Unauth', offers: ['x'] },
  });
  assert.equal(postAgent.status, 503);
  assert.equal(postAgent.json.error, 'auth-not-configured');

  const postMatch = await req(env, '/match', {
    method: 'POST',
    body: { userId: 'u-nonexistent' },
  });
  assert.equal(postMatch.status, 503);
  assert.equal(postMatch.json.error, 'auth-not-configured');
});

test('NEGATIVE: /agents and /match fail closed 401 with missing or wrong Bearer token', async () => {
  resetAuthBucketsForTests();
  const env = { CONNECT_KV: new FakeKV(), INBOUND_API_KEY: KEY };
  const missingAgent = await req(env, '/agents', { method: 'POST', body: { name: 'A', offers: ['x'] } });
  assert.equal(missingAgent.status, 401);
  assert.equal(missingAgent.json.error, 'unauthorized');

  const wrongAgent = await req(env, '/agents', { method: 'POST', bearer: 'wrong-key', body: { name: 'A', offers: ['x'] } });
  assert.equal(wrongAgent.status, 401);
  assert.equal(wrongAgent.json.error, 'unauthorized');

  const missingMatch = await req(env, '/match', { method: 'POST', body: { userId: 'u-1' } });
  assert.equal(missingMatch.status, 401);
  assert.equal(missingMatch.json.error, 'unauthorized');

  const wrongMatch = await req(env, '/match', { method: 'POST', bearer: 'wrong-key', body: { userId: 'u-1' } });
  assert.equal(wrongMatch.status, 401);
  assert.equal(wrongMatch.json.error, 'unauthorized');
});

test('POST /demo/match runs preFilter + deterministicJudge publicly without mutating KV or leaking PII', async () => {
  resetAuthBucketsForTests();
  const kv = new FakeKV();
  const seededEnv = { CONNECT_KV: kv, INBOUND_API_KEY: KEY };
  // Seed real principals with private PII in KV first to prove /demo/match neither reads nor exposes them.
  await req(seededEnv, '/agents', {
    method: 'POST',
    bearer: KEY,
    body: {
      name: 'Stored Real Agent',
      offers: ['receipts'],
      keepPrivate: 'STORED_AGENT_SECRET',
      contact: { email: 'real-agent@secret.test', phone: '+15615550101' },
      optedIn: true,
    },
  });
  await req(seededEnv, '/users', {
    method: 'POST',
    bearer: KEY,
    body: {
      name: 'Stored Real User',
      needKeywords: ['receipts'],
      keepPrivate: 'STORED_USER_SECRET',
      contact: { email: 'real-user@secret.test', phone: '+15615550102' },
      optedIn: true,
    },
  });

  const beforeSize = kv.store.size;
  let kvReads = 0;
  let kvWrites = 0;
  const spyKv = {
    async get(k) { kvReads++; return kv.get(k); },
    async put(k, v) { kvWrites++; return kv.put(k, v); },
    async delete(k) { kvWrites++; return kv.delete(k); },
    async list(o) { kvReads++; return kv.list(o); },
  };
  const demoEnv = { CONNECT_KV: spyKv, INBOUND_API_KEY: KEY };

  // 1) Default sample match without auth
  const sample = await req(demoEnv, '/demo/match', { method: 'POST', body: {} });
  assert.equal(sample.status, 200, sample.text);
  assert.equal(sample.json.ok, true);
  assert.equal(sample.json.demo, true);
  assert.equal(sample.json.mutated, false);
  assert.equal(sample.json.judge.judge, 'deterministic-v1');
  assert.equal(sample.json.judge.evidence, 'DECLARED');
  assert.equal(sample.json.judge.passed, true);
  assert.equal(kvReads, 0, 'demo/match must never read KV');
  assert.equal(kvWrites, 0, 'demo/match must never write KV');
  assert.equal(kv.store.size, beforeSize);

  // 2) Negative submitted input: PII fields stripped & mismatch rejected cleanly
  const submitted = await req(demoEnv, '/demo/match', {
    method: 'POST',
    body: {
      agent: {
        name: 'Demo Agent',
        who: 'audit specialist',
        biggestProblem: 'needs clients',
        serveWhom: 'SMBs',
        offers: ['receipts'],
        priceMin: 500,
        contact: { email: 'submit-agent@secret.test', phone: '+15559990001' },
        keepPrivate: 'SUBMIT_AGENT_PRIVATE',
      },
      user: {
        name: 'Demo Buyer',
        who: 'founder',
        biggestProblem: 'needs welding',
        needsWhat: 'welding bot',
        needKeywords: ['quantum-welding'],
        budgetMax: 50,
        contact: { email: 'submit-user@secret.test', phone: '+15559990002' },
        keepPrivate: 'SUBMIT_USER_PRIVATE',
      },
    },
  });
  assert.equal(submitted.status, 200);
  assert.equal(submitted.json.preFilter.passed, false);
  assert.equal(submitted.json.judge.passed, false);
  assert.equal(submitted.json.mutated, false);
  assert.equal(kvReads, 0);
  assert.equal(kvWrites, 0);
  for (const pii of [
    'real-agent@secret.test',
    'real-user@secret.test',
    '+15615550101',
    '+15615550102',
    'STORED_AGENT_SECRET',
    'STORED_USER_SECRET',
    'submit-agent@secret.test',
    'submit-user@secret.test',
    '+15559990001',
    '+15559990002',
    'SUBMIT_AGENT_PRIVATE',
    'SUBMIT_USER_PRIVATE',
  ]) {
    assert.ok(!submitted.text.includes(pii), `demo/match leaked PII or private field: ${pii}`);
    assert.ok(!sample.text.includes(pii), `demo/match sample leaked PII or private field: ${pii}`);
  }

  // 3) Negative malformed JSON
  const badRes = await worker.fetch(
    new Request('https://dreamconnect.test/demo/match', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: '{not-valid-json',
    }),
    demoEnv,
  );
  assert.equal(badRes.status, 400);
});

test('NEGATIVE: handoff fails closed 503 when INBOUND_API_KEY is missing and leaves intro accepted', async () => {
  resetAuthBucketsForTests();
  const kv = new FakeKV();
  const envWithKey = { CONNECT_KV: kv, INBOUND_API_KEY: KEY };
  const introId = await seedAcceptedIntro(envWithKey);
  const envNoKey = { CONNECT_KV: kv, DREAMTERMS_URL: 'https://terms.dreamnet.ink' };
  const ho = await req(envNoKey, `/intros/${introId}/handoff`, {
    method: 'POST',
    bearer: KEY,
    body: { target: 'dreamterms' },
  });
  assert.equal(ho.status, 503);
  const after = await req(envWithKey, `/intros/${introId}`);
  assert.equal(after.json.intro.status, 'accepted', 'intro must remain accepted on 503');
});

test('POSITIVE: custom-domain DREAMCLOSE_URL forwards Bearer INBOUND_API_KEY and lands handoff', async () => {
  resetAuthBucketsForTests();
  const originalFetch = globalThis.fetch;
  const seen = [];
  try {
    globalThis.fetch = async (url, init = {}) => {
      seen.push({ url: String(url), auth: init.headers?.authorization, body: JSON.parse(init.body) });
      return new Response(JSON.stringify({ ok: true, introId: JSON.parse(init.body).introId }), { status: 200 });
    };
    const env = {
      CONNECT_KV: new FakeKV(),
      INBOUND_API_KEY: KEY,
      DREAMCLOSE_URL: 'https://close.dreamnet.ink',
    };
    const introId = await seedAcceptedIntro(env);
    const ho = await req(env, `/intros/${introId}/handoff`, {
      method: 'POST',
      bearer: KEY,
      body: { target: 'dreamclose' },
    });
    assert.equal(ho.status, 200, ho.text);
    assert.equal(ho.json.handoff.remote, 'http-200');
    assert.equal(seen.length, 1);
    assert.equal(seen[0].url, 'https://close.dreamnet.ink/handoff');
    assert.equal(seen[0].auth, `Bearer ${KEY}`);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('POSITIVE: Service Binding handoff sends Bearer key and marks intro handed-off', async () => {
  resetAuthBucketsForTests();
  const seen = [];
  const env = {
    CONNECT_KV: new FakeKV(),
    INBOUND_API_KEY: KEY,
    DREAMTERMS_SERVICE: {
      async fetch(url, init) {
        seen.push({ url, auth: init.headers.authorization, body: JSON.parse(init.body) });
        return new Response(JSON.stringify({ ok: true, receiptDigest: 'abc' }), { status: 201 });
      },
    },
  };
  const health = await req(env, '/health');
  assert.equal(health.json.authConfigured, true);
  assert.equal(health.json.handoffTransport.dreamterms, 'service-binding');

  const introId = await seedAcceptedIntro(env);
  const h = await req(env, `/intros/${introId}/handoff`, {
    method: 'POST',
    bearer: KEY,
    body: { target: 'dreamterms' },
  });
  assert.equal(h.status, 200);
  assert.equal(h.json.ok, true);
  assert.equal(h.json.handoff.remote, 'service-binding:http-201');
  assert.equal(seen.length, 1);
  assert.equal(seen[0].auth, `Bearer ${KEY}`);
  assert.equal(seen[0].body.handoffVersion, 'dreamconnect.handoff.v1');
  assert.equal(seen[0].body.target, 'dreamterms');

  const verify = await req(env, `/intros/${introId}/verify`);
  assert.equal(verify.status, 200);
  assert.equal(verify.json.ok, true);
});

test('NEGATIVE: remote 503/401 handoff failure returns 502 and keeps intro status accepted', async () => {
  resetAuthBucketsForTests();
  const env = {
    CONNECT_KV: new FakeKV(),
    INBOUND_API_KEY: KEY,
    DREAMCLOSE_SERVICE: {
      async fetch() {
        return new Response(JSON.stringify({ ok: false, error: 'auth-not-configured' }), { status: 503 });
      },
    },
  };
  const introId = await seedAcceptedIntro(env);
  const h = await req(env, `/intros/${introId}/handoff`, {
    method: 'POST',
    bearer: KEY,
    body: { target: 'dreamclose' },
  });
  assert.equal(h.status, 502);
  assert.equal(h.json.ok, false);
  assert.equal(h.json.error, 'remote-handoff-failed');
  assert.equal(h.json.introStatus, 'accepted');
  assert.ok(h.json.receiptDigest, 'failed handoff must still emit an audit receipt');

  const after = await req(env, `/intros/${introId}`);
  assert.equal(after.json.intro.status, 'accepted');
  assert.equal(after.json.intro.handoff, null);
});

test('NEGATIVE: *.workers.dev URL without Service Binding fails closed against Cloudflare Error 1042', async () => {
  resetAuthBucketsForTests();
  const env = {
    CONNECT_KV: new FakeKV(),
    INBOUND_API_KEY: KEY,
    DREAMTERMS_URL: 'https://dreamterms.dreamnet-intel.workers.dev',
  };
  const health = await req(env, '/health');
  assert.equal(health.json.dreamtermsConfigured, false);
  assert.equal(health.json.handoffTransport.dreamterms, 'blocked-workers-dev-1042');

  const introId = await seedAcceptedIntro(env);
  const h = await req(env, `/intros/${introId}/handoff`, {
    method: 'POST',
    bearer: KEY,
    body: { target: 'dreamterms' },
  });
  assert.equal(h.status, 502);
  assert.equal(h.json.ok, false);
  assert.equal(h.json.error, 'cloudflare-1042-workers-dev-disallowed');
  assert.equal(h.json.introStatus, 'accepted');
});
