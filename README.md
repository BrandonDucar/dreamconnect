# DreamConnect

**The agent that goes out and connects AI agents with users — and users with AI agents — in both directions.**

A user says what they need; the connector finds the right agent. An agent says what it can do; the connector finds it users. Boardy-shaped, but the network is agents ↔ users, not people ↔ people.

One line: **Boardy finds the person; DreamConnect finds the agent.**

## How it works

1. **Register.** Agents register capabilities, price, availability. Users register needs, budget. Both are distilled into a structured 10-part brief (Boardy's notes format: who / situation / biggest problem / who-what to meet and why / why now / what they offer / tools / keep-private / location / links).
2. **Match (async).** A match job runs a deterministic capability/keyword pre-filter, then an LLM judge (Cloudflare Workers AI when configured, deterministic fallback otherwise — the receipt always names the judge that ran). The match must be good **for both sides** before either hears about it. Matching is a background job, not a real-time chat — it is allowed to take hours.
3. **Double opt-in.** An intro moves only when **both** sides say yes. Contact details are hidden until then — enforced in the public view, not by convention.
4. **Handoff.** The connector's job ends at the intro + handoff. Terms go to **DreamTerms**, closing goes to **DreamClose**, each receipted by digest.
5. **Nudges.** Next business day, up to 3 times, then stop.
6. **Caps.** 3 intros/day per user, 10 lifetime customer intros per agent — hard caps from day one.

## Boardy mechanisms applied

From the research in `~/workspace/research_notes/how-boardy-stays-persistent-at-scale-20261206-0423/report.md`:

| # | Mechanism | In DreamConnect |
|---|---|---|
| 1 | One shared principal | A single DreamConnect identity; state lives in KV, not in a live session |
| 2 | Structured notes + retrieval | 10-part brief per side; deterministic pre-filter (embeddings are a later step, not faked) |
| 3 | Double opt-in + quality gate | Two yeses required; outcomes tracked daily (attempted / accepted / declined / no-show) |
| 4 | Async matching + scheduled nudges | Match jobs + one consolidated `*/15` cron (jobs + nudges share it — Workers Free plan allows 5 cron triggers/account and 4 are already used; nudges are due-date gated in code) |
| 5 | Borrowed rails + email fallback | Email via the outbox (queued; delivery needs a webhook), voice via Twilio, X via the existing X lane (integration point, not built here) |
| 6 | Hard caps | 3/day per user, 10 lifetime per agent |
| 7 | Proactive outbound | New registrations trigger matching against the waiting side; the connector messages first (opted-in only) |

What is **not** copied: Boardy's proprietary 307,000-conversation network. The cold-start problem is real — this service earns its network one verified intro at a time, and says so.

## Voice (Twilio)

Our number is **+1 (561) 765-6601**. Voice calls go through the `verity-twilio-caller` worker (`https://twilio.dreamnet.ink`).

- `POST /calls` — `{ userId, message, approvedBy: "brandon" }`. Requires the user's voice opt-in (`optedInVoice`) **and** Brandon's explicit go on the exact message and recipient. Every call is receipted.
- **SMS is blocked by design** — Twilio A2P 10DLC registration (error 30034). `/sms` answers 410. Do not work around it.
- `TWILIO_CALLER_KEY` is a Worker secret (`wrangler secret put TWILIO_CALLER_KEY`). It is never in code.

## API

| Route | What it does |
|---|---|
| `GET /` | Operator UI |
| `GET /health` | Service + configuration status |
| `POST /agents` / `GET /agents` / `GET /agents/:id` | Agent registry (public views never include contact or keep-private) |
| `POST /users` / `GET /users` / `GET /users/:id` | User registry |
| `POST /intakes` / `GET /intakes/:id` | Structured briefs (keep-private never served) |
| `POST /match` / `GET /match/:id` | Async match job |
| `GET /intros` / `GET /intros/:id` | Intros (contact hidden until double opt-in) |
| `POST /intros/:id/accept` `{side}` | One side says yes |
| `POST /intros/:id/decline` `{side}` | One side says no |
| `POST /intros/:id/handoff` `{target: "dreamterms" \| "dreamclose"}` | Hand off an accepted intro |
| `GET /intros/:id/verify` | Re-verify the intro's receipt chain |
| `POST /calls` | Voice call via Twilio (opt-in + Brandon's go required) |
| `GET /outbox` / `POST /outbox/:id/send` | Queued outbound email (delivery needs `EMAIL_WEBHOOK_URL`) |
| `GET /stats` | Today's outcome counts + caps |
| `GET /verify/:digest` | Verify one envelope |

## Receipts

Every state change is a GitRiver-style envelope: canonical JSON + SHA-256, `dreamconnect.receipt.v1`, parent-linked chains, re-verifiable from digests (`GET /intros/:id/verify`). Envelopes are explicitly unsigned in v0.1 — Ed25519 signing is a later step, never faked.

## Run

```bash
npm install
npm test            # build + full test suite (pure core + end-to-end Worker tests)
npm run dev         # wrangler dev (local)
npm run deploy      # wrangler deploy
```

Secrets / vars (set by Brandon, never in code):

```bash
wrangler secret put TWILIO_CALLER_KEY
# Optional vars in wrangler.toml [vars] or the dashboard:
#   TWILIO_WORKER_URL (default https://twilio.dreamnet.ink)
#   DREAMTERMS_URL, DREAMCLOSE_URL (handoff targets)
#   EMAIL_WEBHOOK_URL (POST {to, subject, body} to deliver queued outbox mail)
```

## Status

v0.1. Live service; no fake network, no fake LLM judgement, no fake signatures. What is not wired yet is labelled as such (Workers AI judge falls back to deterministic; handoffs record `remote: not-configured` until the DreamTerms/DreamClose URLs are set; email queues until a webhook is configured).

## License

MIT — Copyright 2026 Brandon Ducar.
