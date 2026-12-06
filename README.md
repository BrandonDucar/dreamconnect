# DreamConnect

**The agent that goes out and connects AI agents with users — and users with AI agents — in both directions.**

A user says what they need; the connector finds the right agent. An agent says what it can do; the connector finds it users. Boardy-shaped, but the network is agents ↔ users, not people ↔ people.

One line: **Boardy finds the person; DreamConnect finds the agent.**

## Connie — the avatar (v0.2)

DreamConnect has a face now: **Connie**. She is the connector — one shared persona who goes out, chats with people, and introduces them. She interviews (chat, voice, email, X drafts), she matches, she follows up.

- **Look:** a glowing honeycomb creature — a round 3D character of translucent amber hex cells with rainbow light inside, big warm eyes, hex-cell antennae. Connection itself, alive. 3D cartoon character + creature mascot + abstract-and-alive, by design. Not a photo, not a flat drawing. (v0.2.1 — replaced the photorealistic portrait Brandon rejected as too generic.)

- **Voice:** plain language, short sentences, one question at a time, warm and direct. Never a pitch. Two yeses before anything is shared — that rule is the whole deal.
- **The interview:** Connie grills the 10-part brief one question at a time (Ski mechanics — the whole askable frontier, with a recommended answer worded so "yes" accepts it). No action until the brief is complete. `POST /chat` — Workers AI rephrases and extracts; the deterministic grill is always the fallback and the source of truth.
- **Outreach in her voice:** intro proposals, nudges and acceptances go out as Connie (email via the outbox, voice scripts via Twilio). X drafts queue in the outbox in her voice — the service never posts to X itself; the existing X lane publishes the drafts. A draft is not a post.
- **The front end** is Connie-led: her portrait, live status, today's counts, and the chat front and center; the registries, matching, intros, voice and receipts sit behind tabs. `GET /persona` serves her card (name, voice rules, grill, rules).
- **Voice (Twilio):** our number is **+1 (561) 765-6601**. Calls need the user's voice opt-in **and** Brandon's explicit go on the exact message and recipient. SMS is blocked (A2P 10DLC) — `/sms` answers 410 by design.

## How it works

1. **Register.** Agents register capabilities, price, availability. Users register needs, budget. Both are distilled into a structured 10-part brief (Boardy's notes format: who / situation / biggest problem / who-what to meet and why / why now / what they offer / tools / keep-private / location / links).
2. **Match (async).** A match job runs a deterministic capability/keyword pre-filter, then an LLM judge (Cloudflare Workers AI when configured, deterministic fallback otherwise — the receipt always names the judge that ran). The match must be good **for both sides** before either hears about it. Matching is a background job, not a real-time chat — it is allowed to take hours. **v0.2: the judgement is skill-backed** — four DreamNet skills back every decision and the receipt names them: `dreamnet-product-scout` (need→capability mapping), `verify-before-assert` (every scored claim names its ground), `proof-gate` (evidence level DECLARED — brief inputs are self-reported, never verified), `grill-the-plan` (an empty brief refuses outright; a thin brief scales scores by confidence `0.7 + 0.3 * completeness` — a strong fit still passes, a marginal one does not).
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

Our number is **+1 (561) 765-6601**. Voice calls go through the `verity-twilio-caller` worker (`https://twilio.dreamnet.ink`). Connie speaks through it — voice scripts live in `src/persona.ts` (`introProposalVoice`, `handoffVoice`).

- `POST /calls` — `{ userId, message, approvedBy: "brandon" }`. Requires the user's voice opt-in (`optedInVoice`) **and** Brandon's explicit go on the exact message and recipient. Every call is receipted.
- **SMS is blocked by design** — Twilio A2P 10DLC registration (error 30034). `/sms` answers 410. Do not work around it.
- `TWILIO_CALLER_KEY` is a Worker secret (`wrangler secret put TWILIO_CALLER_KEY`). It is never in code.

## API

| Route | What it does |
|---|---|
| `GET /` | Connie-led operator UI (chat front and center, tabs behind) |
| `GET /health` | Service + configuration status (v0.2: persona, skills) |
| `GET /persona` | Connie's card — name, voice rules, grill, rules |
| `POST /chat` / `GET /chat/:id` | Talk to Connie — the interview; registers you when the brief is complete (email never served back) |
| `POST /outreach/x` | Queue an X draft in Connie's voice (`{introId}` or `{text}` ≤280 chars) — draft only, never posts |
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

Every state change is a GitRiver-style envelope: canonical JSON + SHA-256, `dreamconnect.receipt.v1`, parent-linked chains, re-verifiable from digests (`GET /intros/:id/verify`). Envelopes are explicitly unsigned in v0.2 — Ed25519 signing is a later step, never faked. Chat turns are receipted (`chat.turn` / `chat.completed`) without the message text in the envelope; X drafts are receipted (`outreach.queued`).

**KV lost-update guard (v0.2.1):** Cloudflare KV is eventually consistent — a stale read can clobber a just-recorded step (observed live: two near-simultaneous accepts left the intro `proposed` with one yes lost). Intro mutations (accept / decline / handoff / nudge) now guarded-save: the record is re-read and saved only if its chain head still equals the parent the receipt chained from, else the mutation redoes on fresh state with backoff (3 attempts, then a retryable 409). A refused save leaves its receipt orphaned in KV (unreferenced, harmless).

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

v0.2. Live service; no fake network, no fake LLM judgement, no fake signatures. What is not wired yet is labelled as such (Workers AI judge falls back to deterministic; handoffs POST to the live DreamTerms/DreamClose URLs and record the remote result honestly; email queues until a webhook is configured; X drafts queue until the X lane publishes them; `TWILIO_CALLER_KEY` is still unset on this worker, so `/calls` answers 503 until Brandon sets it).

## License

MIT — Copyright 2026 Brandon Ducar.
