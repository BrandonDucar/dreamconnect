// Inbound Bearer auth + per-isolate brute-force throttling for DreamConnect.
// Mirrors DreamTerms/DreamClose Leg F contract:
// - Missing INBOUND_API_KEY secret => 503 auth-not-configured (fail closed).
// - Missing or invalid Authorization: Bearer <key> => 401 unauthorized.
// - >10 failed auth attempts/min/IP => 429 rate-limited.

const AUTH_FAIL_LIMIT = 10;
const AUTH_FAIL_WINDOW_MS = 60_000;
const failBuckets = new Map<string, number[]>();

export function clientIp(request: Request): string {
  return (
    request.headers.get('cf-connecting-ip') ||
    (request.headers.get('x-forwarded-for') ?? '').split(',')[0].trim() ||
    'unknown'
  );
}

function recordAuthFailure(ip: string): boolean {
  const now = Date.now();
  const prev = (failBuckets.get(ip) ?? []).filter((t) => now - t < AUTH_FAIL_WINDOW_MS);
  prev.push(now);
  failBuckets.set(ip, prev);
  if (failBuckets.size > 5_000) {
    for (const [k, v] of failBuckets) {
      if (v.length === 0 || now - v[v.length - 1] > 3_600_000) failBuckets.delete(k);
    }
  }
  return prev.length > AUTH_FAIL_LIMIT;
}

function constantTimeEqual(a: string, b: string): boolean {
  const enc = new TextEncoder();
  const ba = enc.encode(a);
  const bb = enc.encode(b);
  const len = Math.max(ba.length, bb.length);
  let diff = ba.length ^ bb.length;
  for (let i = 0; i < len; i++) {
    diff |= (ba[i] ?? 0) ^ (bb[i] ?? 0);
  }
  return diff === 0;
}

export function authCheck(request: Request, env: { INBOUND_API_KEY?: string }): Response | null {
  const expected = env.INBOUND_API_KEY?.trim();
  if (!expected) {
    return new Response(
      JSON.stringify({ ok: false, error: 'auth-not-configured' }),
      { status: 503, headers: { 'content-type': 'application/json' } },
    );
  }
  const ip = clientIp(request);
  const header = request.headers.get('authorization') ?? '';
  const match = /^Bearer\s+(.+)$/i.exec(header.trim());
  const token = match?.[1]?.trim() ?? '';
  if (!token || !constantTimeEqual(token, expected)) {
    const throttled = recordAuthFailure(ip);
    return new Response(
      JSON.stringify({
        ok: false,
        error: throttled ? 'rate-limited' : 'unauthorized',
      }),
      {
        status: throttled ? 429 : 401,
        headers: {
          'content-type': 'application/json',
          ...(throttled ? { 'retry-after': '60' } : {}),
        },
      },
    );
  }
  return null;
}

export function resetAuthBucketsForTests(): void {
  failBuckets.clear();
}
