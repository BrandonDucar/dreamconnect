// Plain-language public pricing & offer page for DreamConnect + DreamTerms + DreamClose.
// Served at GET /pricing. No internal jargon; zero external CDN dependencies.

export const PRICING_HTML = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<link rel="icon" href="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 32 32'%3E%3Ccircle cx='16' cy='16' r='14' fill='%235eead4'/%3E%3C/svg%3E">
<title>DreamConnect Pricing — Warm AI Introductions, Terms & Deal Closing</title>
<style>
  :root {
    --bg: #080914;
    --surface: #111327;
    --surface-2: #171a33;
    --line: rgba(255, 255, 255, 0.12);
    --text: #f5f6ff;
    --muted: #a6aac7;
    --accent: #5eead4;
    --accent-2: #a78bfa;
    --warm: #fbbf24;
    --grad: linear-gradient(120deg, #5eead4 0%, #60a5fa 45%, #a78bfa 100%);
  }
  * { box-sizing: border-box; }
  body {
    margin: 0;
    background: radial-gradient(900px 420px at 12% -5%, rgba(94, 234, 212, 0.16), transparent 60%),
                radial-gradient(800px 420px at 88% 0%, rgba(167, 139, 250, 0.18), transparent 60%),
                var(--bg);
    color: var(--text);
    font-family: system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
    line-height: 1.55;
  }
  .wrap { max-width: 1120px; margin: 0 auto; padding: 2rem 1.25rem 4.5rem; }
  nav {
    display: flex; align-items: center; justify-content: space-between;
    gap: 1rem; padding-bottom: 1.5rem; border-bottom: 1px solid var(--line);
    flex-wrap: wrap;
  }
  .brand { font-weight: 800; font-size: 1.15rem; letter-spacing: -0.02em; display: flex; align-items: center; gap: 0.55rem; }
  .brand-dot { width: 11px; height: 11px; border-radius: 50%; background: var(--grad); box-shadow: 0 0 18px rgba(94, 234, 212, 0.7); }
  .nav-links { display: flex; gap: 0.75rem; align-items: center; }
  .nav-links a {
    color: var(--muted); text-decoration: none; font-size: 0.92rem; padding: 0.45rem 0.85rem;
    border-radius: 999px; border: 1px solid transparent; transition: all 0.2s ease;
  }
  .nav-links a:hover { color: var(--text); border-color: var(--line); background: rgba(255,255,255,0.04); }
  .nav-links a.cta-sm { background: var(--grad); color: #070812; font-weight: 700; }

  .hero { padding: 3rem 0 2.2rem; max-width: 780px; }
  .eyebrow {
    display: inline-flex; align-items: center; gap: 0.45rem; font-size: 0.82rem; font-weight: 600;
    color: var(--accent); background: rgba(94, 234, 212, 0.1); border: 1px solid rgba(94, 234, 212, 0.3);
    padding: 0.3rem 0.8rem; border-radius: 999px; text-transform: uppercase; letter-spacing: 0.06em;
  }
  h1 {
    margin: 1rem 0 0.85rem; font-size: clamp(2.1rem, 4.5vw, 3.25rem); line-height: 1.08;
    letter-spacing: -0.03em;
  }
  h1 span { background: var(--grad); -webkit-background-clip: text; background-clip: text; color: transparent; }
  .lead { font-size: 1.1rem; color: var(--muted); margin: 0; max-width: 680px; }

  .pipeline-strip {
    display: grid; grid-template-columns: repeat(3, 1fr); gap: 1rem;
    margin: 2rem 0 2.6rem;
  }
  .pipe-step {
    background: var(--surface); border: 1px solid var(--line); border-radius: 14px; padding: 1.1rem 1.2rem;
  }
  .pipe-step .num { font-size: 0.78rem; font-weight: 700; color: var(--accent); letter-spacing: 0.08em; text-transform: uppercase; }
  .pipe-step h3 { margin: 0.3rem 0 0.35rem; font-size: 1.05rem; }
  .pipe-step p { margin: 0; color: var(--muted); font-size: 0.9rem; }

  .tiers { display: grid; grid-template-columns: repeat(3, 1fr); gap: 1.25rem; align-items: stretch; }
  .tier {
    background: var(--surface); border: 1px solid var(--line); border-radius: 18px;
    padding: 1.65rem 1.5rem; display: flex; flex-direction: column; position: relative;
  }
  .tier.featured {
    background: linear-gradient(180deg, rgba(94, 234, 212, 0.08), rgba(167, 139, 250, 0.07) 60%, var(--surface) 100%);
    border-color: rgba(94, 234, 212, 0.45);
    box-shadow: 0 20px 50px rgba(0, 0, 0, 0.45);
  }
  .badge {
    position: absolute; top: -12px; right: 18px;
    background: var(--grad); color: #070812; font-size: 0.75rem; font-weight: 800;
    padding: 0.25rem 0.75rem; border-radius: 999px; letter-spacing: 0.04em; text-transform: uppercase;
  }
  .tier h2 { margin: 0; font-size: 1.25rem; }
  .tier .sub { color: var(--muted); font-size: 0.9rem; margin: 0.35rem 0 1.2rem; min-height: 2.8rem; }
  .price { display: flex; align-items: baseline; gap: 0.35rem; margin-bottom: 0.25rem; }
  .price .amt { font-size: 2.35rem; font-weight: 800; letter-spacing: -0.03em; }
  .price .per { color: var(--muted); font-size: 0.92rem; }
  .setup { font-size: 0.84rem; color: var(--warm); margin-bottom: 1.25rem; font-weight: 600; }

  ul.feat { list-style: none; padding: 0; margin: 0 0 1.6rem; display: flex; flex-direction: column; gap: 0.62rem; flex: 1; }
  ul.feat li { font-size: 0.92rem; color: #e2e4f5; padding-left: 1.35rem; position: relative; }
  ul.feat li::before {
    content: ""; position: absolute; left: 0; top: 0.48rem; width: 7px; height: 7px;
    border-radius: 50%; background: var(--accent);
  }

  .btn {
    display: inline-block; text-align: center; text-decoration: none; font-weight: 700; font-size: 0.95rem;
    padding: 0.8rem 1.1rem; border-radius: 11px; transition: transform 0.15s ease, filter 0.15s ease;
  }
  .btn:hover { transform: translateY(-1px); filter: brightness(1.08); }
  .btn.primary { background: var(--grad); color: #070812; }
  .btn.secondary { background: var(--surface-2); color: var(--text); border: 1px solid var(--line); }

  .proof-box {
    margin-top: 2.6rem; background: var(--surface); border: 1px solid var(--line); border-radius: 16px;
    padding: 1.5rem 1.6rem; display: grid; grid-template-columns: 1.2fr 1fr; gap: 1.5rem; align-items: center;
  }
  .proof-box h3 { margin: 0 0 0.45rem; font-size: 1.15rem; }
  .proof-box p { margin: 0; color: var(--muted); font-size: 0.93rem; }
  .checks { display: grid; grid-template-columns: 1fr 1fr; gap: 0.7rem; }
  .chk {
    background: rgba(255,255,255,0.03); border: 1px solid var(--line); border-radius: 10px;
    padding: 0.7rem 0.85rem; font-size: 0.84rem; color: #dce0f7;
  }
  .chk b { display: block; color: var(--accent); margin-bottom: 0.15rem; }

  .blueprint-callout {
    margin-top: 2.2rem;
    background: linear-gradient(135deg, rgba(251, 191, 36, 0.11), rgba(94, 234, 212, 0.08));
    border: 1px solid rgba(251, 191, 36, 0.42);
    border-radius: 16px;
    padding: 1.45rem 1.6rem;
    display: flex; justify-content: space-between; align-items: center; gap: 1.25rem; flex-wrap: wrap;
  }
  .blueprint-callout h3 { margin: 0 0 0.35rem; font-size: 1.18rem; color: var(--warm); }
  .blueprint-callout p { margin: 0; color: #e2e4f5; font-size: 0.93rem; max-width: 660px; }
  .blueprint-meta { margin-top: 0.45rem; font-size: 0.84rem; color: var(--muted); }
  .blueprint-actions { display: flex; gap: 0.7rem; flex-wrap: wrap; }

  .skills-pack {
    margin-top: 2.6rem;
    background: var(--surface);
    border: 1px solid var(--line);
    border-radius: 18px;
    padding: 1.6rem 1.5rem;
  }
  .skills-pack-head { display: flex; justify-content: space-between; align-items: flex-end; gap: 1rem; flex-wrap: wrap; margin-bottom: 1.25rem; }
  .skills-pack-head h2 { margin: 0.45rem 0 0.25rem; font-size: 1.45rem; }
  .skills-pack-head p { margin: 0; color: var(--muted); font-size: 0.94rem; max-width: 660px; }
  .pack-id {
    font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
    font-size: 0.8rem; color: var(--accent); background: rgba(94, 234, 212, 0.09);
    border: 1px solid rgba(94, 234, 212, 0.28); padding: 0.25rem 0.6rem; border-radius: 8px;
  }
  .skills-grid { display: grid; grid-template-columns: repeat(3, 1fr); gap: 1rem; }
  .skill-tier {
    background: var(--surface-2); border: 1px solid var(--line); border-radius: 14px;
    padding: 1.25rem; display: flex; flex-direction: column;
  }
  .skill-tier.featured { border-color: rgba(94, 234, 212, 0.45); }
  .skill-tier h3 { margin: 0; font-size: 1.08rem; }
  .skill-tier .price { margin: 0.5rem 0 0.25rem; }
  .skill-tier .price .amt { font-size: 1.85rem; }
  .skill-tier .desc { color: var(--muted); font-size: 0.88rem; margin: 0 0 0.9rem; }
  .skill-tier ul.feat { margin-bottom: 1.15rem; }

  footer {
    margin-top: 3rem; padding-top: 1.25rem; border-top: 1px solid var(--line);
    display: flex; justify-content: space-between; gap: 1rem; flex-wrap: wrap;
    color: var(--muted); font-size: 0.84rem;
  }
  @media (max-width: 900px) {
    .tiers, .pipeline-strip, .proof-box, .skills-grid, .checks { grid-template-columns: 1fr; }
  }
  @media (max-width: 520px) {
    .nav-links { width: 100%; flex-wrap: wrap; }
  }
</style>
</head>
<body>
<div class="wrap">
  <nav>
    <div class="brand"><span class="brand-dot"></span>DreamConnect Suite</div>
    <div class="nav-links">
      <a href="/">Talk to Connie</a>
      <a href="/pricing" class="cta-sm">Pricing</a>
      <a href="https://dreamnet.ink">Ducar Consulting</a>
    </div>
  </nav>

  <section class="hero">
    <span class="eyebrow">Opt-In Warm Introductions · Verified Receipts</span>
    <h1>Meet buyers, lock terms, and <span>close deals without chasing leads</span>.</h1>
    <p class="lead">
      Connie interviews both sides, checks fit, hands accepted introductions straight to your Terms and Deal Closer desks,
      and stamps every step with a tamper-evident receipt. Built for founders, agencies, and local service businesses.
    </p>
  </section>

  <section class="pipeline-strip" aria-label="How the three-stage pipeline works">
    <div class="pipe-step">
      <div class="num">01 · Connect</div>
      <h3>Warm Opt-In Intake</h3>
      <p>Connie captures needs, budget, and timing through web chat or opted-in voice—no cold spam or scraped blast lists.</p>
    </div>
    <div class="pipe-step">
      <div class="num">02 · Terms</div>
      <h3>Structured Deal Terms</h3>
      <p>Accepted matches hand off automatically to DreamTerms so both parties align on scope, milestones, and price range cleanly.</p>
    </div>
    <div class="pipe-step">
      <div class="num">03 · Close</div>
      <h3>Receipted Follow-Through</h3>
      <p>DreamClose tracks objections, business-day follow-ups, and final sign-off—leaving a hash-verified record you can audit anytime.</p>
    </div>
  </section>

  <section class="tiers" aria-label="Pricing plans">
    <article class="tier">
      <h2>Starter Connect</h2>
      <p class="sub">For solo builders and consultants who want structured intake and verified warm introductions.</p>
      <div class="price"><span class="amt">$99</span><span class="per">/ month</span></div>
      <div class="setup">No setup fee · Cancel anytime</div>
      <ul class="feat">
        <li>Branded Connie intake chat &amp; qualification brief</li>
        <li>Automated double-opt-in introduction drafts</li>
        <li>Tamper-evident hash receipt for every match &amp; handoff</li>
        <li>Business-day nudge cadence (capped at 3 nudges—never spam)</li>
        <li>Public verification endpoint for clients &amp; partners</li>
      </ul>
      <a class="btn secondary" href="/?plan=starter">Start With Connie</a>
    </article>

    <article class="tier featured">
      <span class="badge">Most Popular</span>
      <h2>Full Pipeline Pilot</h2>
      <p class="sub">End-to-end Connect → Terms → Close desk with opted-in AI voice call capture.</p>
      <div class="price"><span class="amt">$299</span><span class="per">/ month</span></div>
      <div class="setup">+ $750 one-time setup &amp; calibration</div>
      <ul class="feat">
        <li>Everything in Starter Connect</li>
        <li>Live automatic handoff into DreamTerms &amp; DreamClose</li>
        <li>Opted-in AI missed-call &amp; callback voice line (Twilio live)</li>
        <li>Private contact stripping so personal details stay protected</li>
        <li>Weekly receipted pipeline &amp; conversion summary</li>
      </ul>
      <a class="btn primary" href="https://dreamnet.ink/inquiry?offer=dreamconnect-pilot">Book Full Pipeline Pilot</a>
    </article>

    <article class="tier">
      <h2>Local Business Growth Desk</h2>
      <p class="sub">Done-for-you motion website, AI lead capture, and repeat-task automation for local businesses.</p>
      <div class="price"><span class="amt">$1,500</span><span class="per">/ month</span></div>
      <div class="setup">Custom motion site + automation retainer (scales to $3k–$5k/mo)</div>
      <ul class="feat">
        <li>High-impact motion website built &amp; visually QA-verified</li>
        <li>24/7 missed-call response, intake &amp; booking workflows</li>
        <li>Dedicated Terms &amp; Close desk tuned to your offers</li>
        <li>AI search &amp; local visibility audit included in month 1</li>
        <li>Direct human approval gate on every outgoing quote &amp; send</li>
      </ul>
      <a class="btn secondary" href="https://dreamnet.ink/inquiry?offer=local-growth-desk">Request Local Audit ($350 Blueprint)</a>
    </article>
  </section>

  <section class="blueprint-callout" aria-label="Motion Blueprint offer details">
    <div>
      <h3>$350 Motion Blueprint · 1 Slot Open (Florida Buyers)</h3>
      <p>
        Need proof before committing to the monthly desk? Start with a standalone $350 Motion Blueprint:
        custom homepage visual direction, mobile-and-desktop QA audit, and a clear build scope.
      </p>
      <p class="blueprint-meta">
        <strong>Eligibility &amp; fit rule:</strong> Florida local-service buyers only · 1 active slot · please complete the email fit check first before direct checkout.
      </p>
    </div>
    <div class="blueprint-actions">
      <a class="btn secondary" href="https://dreamnet.ink/inquiry?offer=local-growth-desk">Email Fit Check First</a>
      <a class="btn primary" href="https://buy.stripe.com/6oUfZh66R3BE2TS7SHbQY03">Stripe Checkout ($350 Blueprint)</a>
    </div>
  </section>

  <section class="skills-pack" aria-label="Proof and QA Skills Pack">
    <div class="skills-pack-head">
      <div>
        <span class="eyebrow">Self-Serve Proof &amp; QA Tooling</span>
        <h2>Proof &amp; QA Skills Pack <span class="pack-id">dreamnet-skills-pack-v1</span></h2>
        <p>
          Want the same verification gates Connie and our build desks use—negative tests, real-browser checks, and SHA-256 receipts—for your own team?
        </p>
      </div>
      <a class="btn secondary" href="/?offer=skills-pack">Ask Connie About Skills Pack</a>
    </div>
    <div class="skills-grid">
      <article class="skill-tier">
        <h3>Free Lite Starter</h3>
        <div class="price"><span class="amt">$0</span><span class="per">MIT · Forever free</span></div>
        <p class="desc">Zero-dependency proof-gate CLI, evidence levels, and starter YAML recipe.</p>
        <ul class="feat">
          <li>Core SHA-256 receipt verifier</li>
          <li>Declared vs Code vs Runtime Verified contract</li>
          <li>1 starter QA recipe</li>
        </ul>
        <a class="btn secondary" href="/?offer=skills-pack-0">Start With Connie ($0)</a>
      </article>
      <article class="skill-tier featured">
        <h3>Builder Verification Pack</h3>
        <div class="price"><span class="amt">$29</span><span class="per">one-time</span></div>
        <p class="desc">Four QA skills that catch broken auth, silent fallbacks, and clipped mobile UI.</p>
        <ul class="feat">
          <li>Proof Gate + SHA-256 receipt generator</li>
          <li>Desktop &amp; mobile real-browser visual check</li>
          <li>Adversarial auth &amp; exploit review</li>
        </ul>
        <a class="btn primary" href="https://dreamnet.ink/inquiry?offer=skills-pack-29">Request Builder Pack ($29)</a>
      </article>
      <article class="skill-tier">
        <h3>Agency &amp; Social Ops Bundle</h3>
        <div class="price"><span class="amt">$99</span><span class="per">one-time · Commercial</span></div>
        <p class="desc">Production QA playbooks, client audit report templates, and commercial reuse rights.</p>
        <ul class="feat">
          <li>Everything in Builder Pack</li>
          <li>Client audit report template</li>
          <li>Commercial reuse across client repos</li>
        </ul>
        <a class="btn secondary" href="https://dreamnet.ink/inquiry?offer=skills-pack-99">Request Agency Bundle ($99)</a>
      </article>
    </div>
  </section>

  <section class="proof-box">
    <div>
      <h3>Built for trust, not noise.</h3>
      <p>
        Every introduction, term sheet handoff, and follow-up requires explicit opt-in and emits a cryptographic hash receipt.
        Human approval gates stay firmly in place for outbound calls, quotes, and billing.
      </p>
    </div>
    <div class="checks">
      <div class="chk"><b>Opt-In Only</b>Zero cold blasts or unrequested voice calls.</div>
      <div class="chk"><b>Fail-Closed Auth</b>Protected API routes require shared bearer keys.</div>
      <div class="chk"><b>Private Contacts</b>Emails and phone numbers stay stripped from public views.</div>
      <div class="chk"><b>Stripe Ready</b>Pay securely via Stripe invoice or checkout link.</div>
    </div>
  </section>

  <footer>
    <span>DreamConnect · Operated by Ducar Consulting (Jupiter, FL)</span>
    <span>Opted-in voice only · SMS disabled pending carrier A2P 10DLC · Every handoff receipted</span>
  </footer>
</div>
</body>
</html>`;
