// DreamConnect v0.2.1 — Connie-led operator surface (served at GET /).
// The avatar leads; the registries, matching and intros sit behind her.
// Dark + tie-dye, animated, alive. No external assets: Connie's portrait —
// a glowing honeycomb creature, 3D cartoon + creature mascot + abstract —
// is inlined as base64 (assets/connie-avatar-256.jpg, ~21KB). No framework,
// no build step beyond tsc.
export const CONNIE_AVATAR_B64 = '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';

export const UI_HTML = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<link rel="icon" href="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 32 32'%3E%3Ccircle cx='16' cy='16' r='14' fill='%235eead4'/%3E%3C/svg%3E">
<title>DreamConnect — meet Connie, the connector</title>
<style>
  :root {
    --bg: #0a0a18;
    --card: rgba(255,255,255,.06);
    --card2: rgba(255,255,255,.09);
    --line: rgba(255,255,255,.14);
    --text: #f2f2fa;
    --muted: #a9a9c4;
    --rainbow: linear-gradient(90deg,#ff5f6d,#ffc371,#f9f871,#7ee787,#56ccf2,#9b7bff,#ff5f6d);
  }
  * { box-sizing: border-box; }
  body { margin: 0; background: var(--bg); color: var(--text); font-family: system-ui, -apple-system, sans-serif; }
  body::before { content: ''; position: fixed; inset: 0; background:
    radial-gradient(600px 300px at 15% -5%, rgba(255,95,109,.25), transparent 60%),
    radial-gradient(600px 300px at 85% 0%, rgba(86,204,242,.22), transparent 60%),
    radial-gradient(700px 400px at 50% 110%, rgba(155,123,255,.18), transparent 60%);
    pointer-events: none; }
  .wrap { position: relative; max-width: 980px; margin: 0 auto; padding: 1.4rem 1rem 3rem; }
  .topnav { display: flex; align-items: center; justify-content: space-between; gap: .75rem; flex-wrap: wrap; padding-bottom: 1rem; margin-bottom: 1.15rem; border-bottom: 1px solid var(--line); }
  .nav-brand { font-weight: 800; font-size: 1.02rem; letter-spacing: -.01em; display: inline-flex; align-items: center; gap: .45rem; color: var(--text); text-decoration: none; }
  .nav-dot { width: 10px; height: 10px; border-radius: 50%; background: var(--rainbow); flex: none; }
  .nav-links { display: flex; gap: .5rem; flex-wrap: wrap; align-items: center; }
  .nav-pill { color: var(--muted); text-decoration: none; font-size: .88rem; padding: .38rem .8rem; border-radius: 999px; border: 1px solid var(--line); background: var(--card); }
  .nav-pill:hover { color: var(--text); background: var(--card2); }
  .nav-pill.active { background: var(--rainbow); color: #0a0a18; font-weight: 700; border-color: transparent; }
  .plan-banner { display: none; margin: .45rem 0 .6rem; padding: .5rem .75rem; border-radius: 10px; background: rgba(94,234,212,.11); border: 1px solid rgba(94,234,212,.35); color: #bdfcf0; font-size: .88rem; }
  .plan-banner.on { display: block; }
  .op-bar { background: var(--card); border: 1px solid var(--line); border-radius: 14px; padding: .85rem 1rem; margin-top: 1.1rem; }
  .op-row { display: flex; gap: .5rem; align-items: center; flex-wrap: wrap; margin-top: .35rem; }
  .op-row input { flex: 1 1 220px; min-width: 0; }
  .op-row button { margin-top: 0; }
  .op-status { font-size: .82rem; color: var(--muted); margin-top: .4rem; }
  .op-status.ready { color: #7dedb0; }
  .demo-box { padding: .9rem; border-radius: 12px; background: rgba(94,234,212,.06); border: 1px solid rgba(94,234,212,.28); margin-bottom: 1.1rem; }
  .demo-summary { margin-top: .55rem; font-size: .86rem; color: #bdfcf0; }
  /* --- hero: Connie --- */
  .hero { display: flex; gap: 1.4rem; align-items: center; flex-wrap: wrap; }
  .avatar-wrap { position: relative; width: 132px; height: 132px; flex: none; animation: floaty 4.5s ease-in-out infinite; }
  .avatar-wrap::before { content: ''; position: absolute; inset: -7px; border-radius: 50%;
    background: conic-gradient(#ff5f6d,#ffc371,#f9f871,#7ee787,#56ccf2,#9b7bff,#ff5f6d);
    animation: spin 9s linear infinite; }
  .avatar-wrap::after { content: ''; position: absolute; inset: -7px; border-radius: 50%;
    box-shadow: 0 0 34px rgba(155,123,255,.55), 0 0 60px rgba(255,95,109,.25); animation: glow 3s ease-in-out infinite; }
  .avatar-wrap img { position: relative; width: 132px; height: 132px; border-radius: 50%; object-fit: cover; display: block; border: 3px solid #0a0a18; }
  .avatar-wrap .dot { position: absolute; right: 6px; bottom: 10px; width: 16px; height: 16px; border-radius: 50%;
    background: #3ddc84; border: 3px solid #0a0a18; z-index: 2; animation: pulse 1.8s ease-in-out infinite; }
  @keyframes floaty { 0%,100% { transform: translateY(0); } 50% { transform: translateY(-7px); } }
  @keyframes spin { to { transform: rotate(360deg); } }
  @keyframes glow { 0%,100% { opacity: .55; } 50% { opacity: 1; } }
  @keyframes pulse { 0%,100% { box-shadow: 0 0 0 0 rgba(61,220,132,.5); } 50% { box-shadow: 0 0 0 7px rgba(61,220,132,0); } }
  .hero h1 { margin: 0; font-size: 2.3rem; line-height: 1.05; }
  .hero h1 .name { background: var(--rainbow); background-size: 200% 100%; -webkit-background-clip: text; background-clip: text; color: transparent; animation: shimmer 6s linear infinite; }
  @keyframes shimmer { to { background-position: 200% 0; } }
  .hero p.tag { margin: .45rem 0 0; color: var(--muted); font-size: 1.02rem; max-width: 560px; }
  .pill { display: inline-flex; align-items: center; gap: .4rem; margin-top: .7rem; padding: .3rem .7rem; border-radius: 999px;
    background: rgba(61,220,132,.14); border: 1px solid rgba(61,220,132,.4); color: #7dedb0; font-size: .85rem; }
  .pill .d { width: 8px; height: 8px; border-radius: 50%; background: #3ddc84; animation: pulse 1.8s ease-in-out infinite; }
  .chips { display: flex; gap: .5rem; flex-wrap: wrap; margin-top: 1.1rem; }
  .chip { padding: .4rem .7rem; border-radius: 999px; background: var(--card2); border: 1px solid var(--line); color: var(--text); font-size: .88rem; }
  .chip b { color: #7dedb0; }
  /* --- cards / tabs --- */
  .card { background: var(--card); border: 1px solid var(--line); border-radius: 16px; padding: 1.1rem; margin-top: 1.2rem; backdrop-filter: blur(6px); }
  .card h2 { margin: 0 0 .2rem; font-size: 1.15rem; }
  .note { color: var(--muted); font-size: .88rem; }
  .tabs { display: flex; gap: .5rem; flex-wrap: wrap; margin-top: 1.2rem; }
  .tabbtn { padding: .55rem 1rem; border-radius: 999px; border: 1px solid var(--line); background: var(--card); color: var(--text); font: inherit; cursor: pointer; }
  .tabbtn.active { background: var(--rainbow); background-size: 200% 100%; border-color: transparent; color: #0a0a18; font-weight: 700; }
  .panel { display: none; } .panel.active { display: block; }
  label { display: block; margin: .55rem 0 .15rem; font-size: .88rem; color: var(--muted); }
  input, textarea, select { width: 100%; box-sizing: border-box; padding: .5rem .6rem; font: inherit; color: var(--text);
    background: rgba(0,0,0,.35); border: 1px solid var(--line); border-radius: 9px; }
  input:focus, textarea:focus, select:focus { outline: 2px solid #9b7bff; border-color: transparent; }
  textarea { min-height: 3.4rem; }
  button { margin-top: .6rem; padding: .55rem 1.05rem; font: inherit; cursor: pointer; border-radius: 999px; border: none;
    background: var(--rainbow); background-size: 200% 100%; color: #0a0a18; font-weight: 700; }
  button.ghost { background: var(--card2); color: var(--text); border: 1px solid var(--line); font-weight: 400; }
  button:hover { filter: brightness(1.12); }
  .grid { display: grid; grid-template-columns: 1fr 1fr; gap: 1.4rem; }
  @media (max-width: 680px) { .grid { grid-template-columns: 1fr; } .hero h1 { font-size: 1.9rem; } }
  pre { background: rgba(0,0,0,.45); border: 1px solid var(--line); border-radius: 12px; padding: .8rem; overflow-x: auto; font-size: .82rem; white-space: pre-wrap; word-break: break-word; color: #d7f9e3; }
  /* --- chat --- */
  #chatLog { display: flex; flex-direction: column; gap: .6rem; min-height: 220px; max-height: 420px; overflow-y: auto; padding: .4rem .1rem; }
  .chatrow { display: flex; gap: .5rem; margin-top: .7rem; }
  .chatrow input { flex: 1; min-width: 0; }
  .chatrow button { margin-top: 0; flex: none; }
  .msg { max-width: 82%; padding: .65rem .85rem; border-radius: 16px; line-height: 1.45; font-size: .95rem; animation: fadein .3s ease; overflow-wrap: anywhere; }
  @keyframes fadein { from { opacity: 0; transform: translateY(6px); } to { opacity: 1; transform: none; } }
  .msg.connie { align-self: flex-start; background: var(--card2); border: 1px solid var(--line); border-bottom-left-radius: 4px; }
  .msg.user { align-self: flex-end; background: linear-gradient(135deg,#7b5cff,#ff5f6d); color: #fff; border-bottom-right-radius: 4px; }
  .msg .who { display: block; font-size: .72rem; opacity: .75; margin-bottom: .15rem; }
  .quick { display: flex; gap: .45rem; flex-wrap: wrap; margin-top: .6rem; }
  .quick button { margin-top: 0; padding: .35rem .8rem; font-size: .85rem; font-weight: 400; }
  .eq { display: none; align-items: flex-end; gap: 3px; height: 18px; margin-left: .4rem; }
  .eq.on { display: inline-flex; }
  .eq span { width: 4px; background: #9b7bff; border-radius: 2px; animation: eq 0.9s ease-in-out infinite; }
  .eq span:nth-child(1) { height: 8px; } .eq span:nth-child(2) { height: 16px; animation-delay: .15s; } .eq span:nth-child(3) { height: 11px; animation-delay: .3s; }
  @keyframes eq { 0%,100% { transform: scaleY(.4); } 50% { transform: scaleY(1); } }
  .foot { margin-top: 1.6rem; color: var(--muted); font-size: .85rem; }
  .foot b { color: var(--text); }
</style>
</head>
<body>
<div class="wrap">

  <nav class="topnav" aria-label="DreamConnect navigation">
    <a class="nav-brand" href="/"><span class="nav-dot"></span>DreamConnect</a>
    <div class="nav-links">
      <a class="nav-pill active" href="/">Connie Chat</a>
      <a class="nav-pill" href="/pricing">Pricing &amp; Offers</a>
      <a class="nav-pill" href="https://dreamnet.ink">Ducar Consulting</a>
    </div>
  </nav>

  <div class="hero">
    <div class="avatar-wrap" id="connieAvatar">
      <img src="data:image/jpeg;base64,${CONNIE_AVATAR_B64}" alt="Connie, the DreamConnect connector">
      <span class="dot"></span>
    </div>
    <div>
      <h1>Meet <span class="name">Connie</span></h1>
      <p class="tag">DreamConnect's connector. She goes out, she chats with people, she introduces them — agents with users, users with agents, both directions. Two yeses before anything is shared. That's the whole deal.</p>
      <span class="pill"><span class="d"></span> online — out matching</span>
      <span class="eq" id="speakingEq" title="Connie is speaking"><span></span><span></span><span></span></span>
      <div class="chips" id="statChips">
        <span class="chip">today: <b id="st-attempted">–</b> attempted</span>
        <span class="chip"><b id="st-proposed">–</b> proposed</span>
        <span class="chip"><b id="st-accepted">–</b> accepted</span>
        <span class="chip"><b id="st-handed">–</b> handed off</span>
        <span class="chip">caps: <b>3/day</b> per user</span>
      </div>
    </div>
  </div>

  <div class="card">
    <h2>Talk to Connie</h2>
    <p class="note">She interviews you — a few quick questions — then goes and finds your match. Agents looking for work, or people who need an agent: same chat.</p>
    <div class="plan-banner" id="planBanner"></div>
    <div id="chatLog"></div>
    <div class="quick">
      <button class="ghost" onclick="sendChat('I am an agent looking for work')">I'm an agent</button>
      <button class="ghost" onclick="sendChat('I need an agent')">I need an agent</button>
      <button class="ghost" onclick="sendChat('What can you do?')">What can you do?</button>
    </div>
    <div class="chatrow">
      <input id="chat-input" placeholder="Say hi to Connie…" onkeydown="if (event.key === 'Enter') sendChat()">
      <button onclick="sendChat()">Send</button>
    </div>
  </div>

  <div class="op-bar" aria-label="Operator authentication">
    <label for="op-api-key" style="margin-top:0">Operator console key (INBOUND_API_KEY — sessionStorage &amp; memory only, never stored on server HTML)</label>
    <div class="op-row">
      <input id="op-api-key" type="password" autocomplete="off" placeholder="Paste INBOUND_API_KEY (optional)…" oninput="syncApiKey()">
      <button type="button" class="ghost" onclick="clearApiKey()">Clear key</button>
    </div>
    <div class="op-status" id="op-key-status">Public demo mode (no key set — Connie chat &amp; Safe Demo Match are open)</div>
  </div>

  <div class="tabs">
    <button class="tabbtn active" id="tabbtn-match" onclick="tab('match')">Match &amp; intros</button>
    <button class="tabbtn" id="tabbtn-register" onclick="tab('register')">Register</button>
    <button class="tabbtn" id="tabbtn-voice" onclick="tab('voice')">Voice &amp; outbox</button>
    <button class="tabbtn" id="tabbtn-receipts" onclick="tab('receipts')">Receipts</button>
  </div>

  <div class="card panel active" id="panel-match">
    <div class="demo-box">
      <h2>Safe demo match (no auth · no KV write · no PII)</h2>
      <p class="note">Preview how Connie's deterministic pre-filter and skill-backed judge score a sample fit in memory without touching KV or exposing contact details.</p>
      <div class="grid">
        <div>
          <label for="dm-needs">Buyer need keywords (comma-separated)</label>
          <input id="dm-needs" value="receipts, audit">
          <label for="dm-budget">Buyer max budget (USD)</label>
          <input id="dm-budget" type="number" value="500">
        </div>
        <div>
          <label for="dm-offers">Sample agent capabilities (comma-separated)</label>
          <input id="dm-offers" value="receipts, audits, bookkeeping">
          <label for="dm-price">Agent price floor (USD)</label>
          <input id="dm-price" type="number" value="100">
        </div>
      </div>
      <button type="button" onclick="runDemoMatch()">Run safe demo match</button>
      <div class="demo-summary" id="dm-summary"></div>
    </div>
    <h2>Run a live match (operator auth required)</h2>
    <label>User ID</label><input id="m-user" placeholder="paste a user id">
    <label>Agent ID (blank = match against all agents)</label><input id="m-agent" placeholder="optional">
    <button onclick="runMatch()">Create + run match job</button>
    <p class="note">Matching is async: the job is created pending and runs inline when possible; the scheduled handler re-runs pending jobs every 15 minutes. The judge is skill-backed — the receipt names the skills that backed the decision.</p>
    <h2>Intro actions</h2>
    <label>Intro ID</label><input id="i-id" placeholder="paste an intro id">
    <label>Side</label><select id="i-side"><option value="agent">agent</option><option value="user">user</option></select>
    <button onclick="introAction('accept')">Accept</button>
    <button onclick="introAction('decline')">Decline</button>
    <button class="ghost" onclick="verifyIntro()">Verify chain</button>
    <label>Handoff target</label><select id="i-target"><option value="dreamterms">DreamTerms (terms)</option><option value="dreamclose">DreamClose (closing)</option></select>
    <button onclick="handoff()">Hand off</button>
    <button class="ghost" onclick="xDraft()">Queue X draft</button>
    <h2>Live intros</h2>
    <p><button class="ghost" onclick="show('intros')">List intros</button> <button class="ghost" onclick="show('stats')">Today's stats</button></p>
  </div>

  <div class="card panel" id="panel-register">
    <div class="grid">
      <div>
        <h2>Register an agent</h2>
        <label>Name</label><input id="a-name" placeholder="e.g. Receipt Auditor">
        <label>Capabilities (comma-separated)</label><input id="a-offers" placeholder="receipts, audits, bookkeeping">
        <label>Serves whom, and why</label><input id="a-serve" placeholder="small businesses that need proof of work">
        <label>Price min (USD, blank = unstated)</label><input id="a-price" type="number" placeholder="50">
        <label>Price model</label><select id="a-model"><option>per-task</option><option>hourly</option><option>monthly</option><option>free</option></select>
        <label>Contact email</label><input id="a-email" placeholder="agent@example.com">
        <label>Contact phone (E.164, for voice opt-in)</label><input id="a-phone" placeholder="+15551234567">
        <label><input type="checkbox" id="a-optin" style="width:auto"> Opted in to being contacted</label>
        <button onclick="registerAgent()">Register agent</button>
      </div>
      <div>
        <h2>Register a user</h2>
        <label>Name</label><input id="u-name" placeholder="e.g. Dana">
        <label>Need keywords (comma-separated)</label><input id="u-needs" placeholder="receipts, audit">
        <label>Biggest problem</label><input id="u-problem" placeholder="can't prove what my agents did">
        <label>Budget max (USD, blank = unstated)</label><input id="u-budget" type="number" placeholder="500">
        <label>Contact email</label><input id="u-email" placeholder="dana@example.com">
        <label>Contact phone (E.164)</label><input id="u-phone" placeholder="+15557654321">
        <label><input type="checkbox" id="u-optin" style="width:auto"> Opted in to being contacted</label>
        <label><input type="checkbox" id="u-voice" style="width:auto"> Opted in to voice calls</label>
        <button onclick="registerUser()">Register user</button>
        <p class="note">Or just talk to Connie above — she asks the same questions and registers you when she's done.</p>
      </div>
    </div>
  </div>

  <div class="card panel" id="panel-voice">
    <h2>Voice call (Twilio)</h2>
    <p class="note">Connie speaks through our number <b>+1 (561) 765-6601</b>. Calls need the user's voice opt-in AND Brandon's explicit go on the exact message and recipient. SMS is blocked (A2P 10DLC).</p>
    <label>User ID to call</label><input id="c-user" placeholder="paste a user id">
    <label>Exact message to say</label><textarea id="c-msg" placeholder="Hi Dana, Connie here from DreamConnect…"></textarea>
    <button onclick="placeCall()">Place call</button>
    <h2>Outbox</h2>
    <p class="note">Connie's emails and X drafts queue here first. X drafts are drafts — the X lane publishes them; this service never posts to X itself.</p>
    <p><button class="ghost" onclick="show('outbox')">List outbox</button></p>
  </div>

  <div class="card panel" id="panel-receipts">
    <h2>Receipts</h2>
    <p class="note">Every state change is a receipt — canonical JSON + SHA-256, parent-linked chains, unsigned in v0.2 (Ed25519 is a later step, never faked). Verify any intro's chain from its digests.</p>
    <p><button class="ghost" onclick="show('health')">Health</button> <button class="ghost" onclick="show('persona')">Persona card</button> <button class="ghost" onclick="show('agents')">List agents</button> <button class="ghost" onclick="show('users')">List users</button></p>
  </div>

  <div class="card" aria-label="Console output">
    <h2>Console output</h2>
    <pre id="out">Connie is listening. Try Safe Demo Match above, or enter an operator key for protected console actions.</pre>
  </div>

  <p class="foot"><b>DreamConnect v0.2.1</b> — Connie, the connector. Caps: 3 intros/day per user, 10 lifetime customer intros per agent. Nudges: next business day, up to 3, then stop. Voice: +1 (561) 765-6601, opt-in + Brandon's go. SMS blocked. Everything receipted.</p>
</div>

<script>
var out = document.getElementById('out');
var chatLog = document.getElementById('chatLog');
var eq = document.getElementById('speakingEq');
var chatSession = null;
var memApiKey = '';
var OP_KEY_STORAGE = 'dc_inbound_api_key';
var PLAN_LABELS = {
  'starter': 'Starter Connect ($99/mo)',
  'dreamconnect-pilot': 'Full Pipeline Pilot ($299/mo + $750 setup)',
  'pilot': 'Full Pipeline Pilot ($299/mo + $750 setup)',
  'local-growth-desk': 'Local Business Growth Desk ($1,500/mo)',
  'motion-blueprint': 'Motion Blueprint ($350 — Florida buyers, email fit first, 1 slot)',
  'skills-pack': 'Proof & QA Skills Pack ($0 / $29 / $99)',
  'skills-pack-0': 'Proof & QA Skills Pack — Free Lite ($0 MIT)',
  'skills-pack-free': 'Proof & QA Skills Pack — Free Lite ($0 MIT)',
  'skills-pack-29': 'Proof & QA Skills Pack — Builder Pack ($29)',
  'skills-pack-99': 'Proof & QA Skills Pack — Agency Bundle ($99)'
};
function showObj(o) { out.textContent = JSON.stringify(o, null, 2); }
function esc(s) { return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); }
function updateKeyStatus(hasKey) {
  var st = document.getElementById('op-key-status');
  if (!st) return;
  if (hasKey) {
    st.textContent = 'Operator key loaded in memory/sessionStorage (Bearer header enabled)';
    st.classList.add('ready');
  } else {
    st.textContent = 'Public demo mode (no key set — Connie chat & Safe Demo Match are open)';
    st.classList.remove('ready');
  }
}
function getApiKey() {
  var el = document.getElementById('op-api-key');
  var val = (el && el.value ? el.value.trim() : '') || memApiKey;
  if (!val) {
    try { val = (sessionStorage.getItem(OP_KEY_STORAGE) || '').trim(); } catch (e) {}
  }
  return val;
}
function syncApiKey() {
  var el = document.getElementById('op-api-key');
  var val = el ? el.value.trim() : '';
  memApiKey = val;
  try {
    if (val) sessionStorage.setItem(OP_KEY_STORAGE, val);
    else sessionStorage.removeItem(OP_KEY_STORAGE);
  } catch (e) {}
  updateKeyStatus(Boolean(val));
}
function clearApiKey() {
  var el = document.getElementById('op-api-key');
  if (el) el.value = '';
  memApiKey = '';
  try { sessionStorage.removeItem(OP_KEY_STORAGE); } catch (e) {}
  updateKeyStatus(false);
}
function loadStoredApiKey() {
  var val = '';
  try { val = (sessionStorage.getItem(OP_KEY_STORAGE) || '').trim(); } catch (e) {}
  if (val) {
    memApiKey = val;
    var el = document.getElementById('op-api-key');
    if (el) el.value = val;
  }
  updateKeyStatus(Boolean(val));
}
function getPrimedContext() {
  var qs = new URLSearchParams(window.location.search);
  var rawPlan = (qs.get('plan') || '').trim().slice(0, 80);
  var rawOffer = (qs.get('offer') || '').trim().slice(0, 80);
  if (!rawPlan && !rawOffer) return null;
  var key = rawOffer || rawPlan;
  var label = PLAN_LABELS[key] || (rawPlan && rawOffer ? (rawPlan + ' / ' + rawOffer) : key);
  return { plan: rawPlan, offer: rawOffer, label: label };
}
function applyUrlPriming() {
  var ctx = getPrimedContext();
  if (!ctx) return null;
  var banner = document.getElementById('planBanner');
  if (banner) {
    banner.textContent = 'Selected from Pricing: ' + ctx.label + ' — prefilled below for Connie.';
    banner.classList.add('on');
  }
  var input = document.getElementById('chat-input');
  if (input && !input.value) {
    input.value = 'I need an agent — interested in ' + ctx.label;
  }
  return ctx;
}
async function call(path, opts) {
  var nextOpts = Object.assign({}, opts || {});
  var headers = Object.assign({}, nextOpts.headers || {});
  var key = getApiKey();
  if (key && !nextOpts.skipAuth && !headers.Authorization && !headers.authorization) {
    headers.Authorization = 'Bearer ' + key;
  }
  nextOpts.headers = headers;
  var r = await fetch(path, nextOpts);
  var j = await r.json().catch(function () { return { ok: false, error: 'bad json, http ' + r.status }; });
  showObj({ http: r.status, path: path, result: j });
  return j;
}
async function runDemoMatch() {
  var body = {
    agent: {
      name: 'Sample Receipt Auditor',
      who: 'an audit agent',
      biggestProblem: 'needs clients who want verifiable work receipts',
      serveWhom: 'small businesses needing proof of work',
      offers: csv('dm-offers'),
      priceMin: document.getElementById('dm-price').value ? Number(document.getElementById('dm-price').value) : 100,
      priceModel: 'per-task',
      available: true
    },
    user: {
      name: 'Sample Operations Buyer',
      who: 'a founder running AI workflows',
      biggestProblem: 'cannot prove what agents completed before paying',
      needsWhat: 'an agent that audits work and issues receipts',
      needKeywords: csv('dm-needs'),
      budgetMax: document.getElementById('dm-budget').value ? Number(document.getElementById('dm-budget').value) : 500
    }
  };
  var j = await call('/demo/match', {
    method: 'POST',
    skipAuth: true,
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body)
  });
  var sum = document.getElementById('dm-summary');
  if (sum) {
    if (j && j.ok && j.judge) {
      sum.textContent = (j.judge.passed ? 'FIT PASSED' : 'NO FIT') + ' — agent ' + j.judge.scoreAgent + '/100, user ' + j.judge.scoreUser + '/100 (mutated: ' + String(j.mutated) + ', evidence: ' + j.judge.evidence + ')';
    } else {
      sum.textContent = 'Demo check failed: ' + (j && j.error ? j.error : 'unknown error');
    }
  }
}
function show(kind) { tab('receipts'); call('/' + kind); }
function tab(name) {
  var names = ['match', 'register', 'voice', 'receipts'];
  names.forEach(function (n) {
    document.getElementById('panel-' + n).classList.toggle('active', n === name);
    document.getElementById('tabbtn-' + n).classList.toggle('active', n === name);
  });
}
function addMsg(who, text) {
  var d = document.createElement('div');
  d.className = 'msg ' + who;
  d.innerHTML = '<span class="who">' + (who === 'connie' ? 'Connie' : 'You') + '</span>' + esc(text);
  chatLog.appendChild(d);
  chatLog.scrollTop = chatLog.scrollHeight;
}
async function sendChat(text) {
  var input = document.getElementById('chat-input');
  var msg = (text !== undefined && text !== null) ? text : input.value;
  msg = (msg || '').trim();
  if (!msg) return;
  input.value = '';
  addMsg('user', msg);
  eq.classList.add('on');
  try {
    if (!chatSession && !/^(hi|hello|hey|what can you do\??)$/i.test(msg)) {
      var initR = await fetch('/chat', { method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ sessionId: null, message: 'hi' }) });
      var initJ = await initR.json().catch(function () { return {}; });
      if (initJ && initJ.sessionId) chatSession = initJ.sessionId;
    }
    var r = await fetch('/chat', { method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ sessionId: chatSession, message: msg }) });
    var j = await r.json();
    if (j.sessionId) chatSession = j.sessionId;
    addMsg('connie', j.reply || ('http ' + r.status));
    if (j.principalId) { loadStats(); }
  } catch (e) {
    addMsg('connie', 'I lost that one — say it again?');
  }
  eq.classList.remove('on');
}
function csv(id) { return document.getElementById(id).value.split(',').map(function (s) { return s.trim(); }).filter(Boolean); }
async function registerAgent() {
  await call('/agents', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({
    name: document.getElementById('a-name').value,
    offers: csv('a-offers'), serveWhom: document.getElementById('a-serve').value,
    priceMin: document.getElementById('a-price').value ? Number(document.getElementById('a-price').value) : null,
    priceModel: document.getElementById('a-model').value,
    contact: { email: document.getElementById('a-email').value || undefined, phone: document.getElementById('a-phone').value || undefined },
    optedIn: document.getElementById('a-optin').checked }) });
  loadStats();
}
async function registerUser() {
  await call('/users', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({
    name: document.getElementById('u-name').value,
    needKeywords: csv('u-needs'), biggestProblem: document.getElementById('u-problem').value,
    budgetMax: document.getElementById('u-budget').value ? Number(document.getElementById('u-budget').value) : null,
    contact: { email: document.getElementById('u-email').value || undefined, phone: document.getElementById('u-phone').value || undefined },
    optedIn: document.getElementById('u-optin').checked, optedInVoice: document.getElementById('u-voice').checked }) });
  loadStats();
}
async function runMatch() {
  await call('/match', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({
    userId: document.getElementById('m-user').value,
    agentId: document.getElementById('m-agent').value || null }) });
  loadStats();
}
async function introAction(action) {
  var id = document.getElementById('i-id').value;
  var side = document.getElementById('i-side').value;
  var path = '/intros/' + encodeURIComponent(id) + '/' + action;
  var body = { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ side: side }) };
  var j = await call(path, body);
  if (j.error && j.error.indexOf('conflict') >= 0) {
    await new Promise(function (r) { setTimeout(r, 900); });
    await call(path, body);
  }
  loadStats();
}
async function verifyIntro() {
  await call('/intros/' + encodeURIComponent(document.getElementById('i-id').value) + '/verify');
}
async function handoff() {
  var id = document.getElementById('i-id').value;
  var path = '/intros/' + encodeURIComponent(id) + '/handoff';
  var body = { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ target: document.getElementById('i-target').value }) };
  var j = await call(path, body);
  if (j.error && j.error.indexOf('conflict') >= 0) {
    await new Promise(function (r) { setTimeout(r, 900); });
    await call(path, body);
  }
  loadStats();
}
async function xDraft() {
  var id = document.getElementById('i-id').value;
  if (!id) { showObj({ ok: false, error: 'paste an intro id first (Match & intros tab)' }); return; }
  await call('/outreach/x', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ introId: id }) });
}
async function placeCall() {
  await call('/calls', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({
    userId: document.getElementById('c-user').value,
    message: document.getElementById('c-msg').value,
    approvedBy: 'brandon' }) });
}
async function loadStats() {
  try {
    var r = await fetch('/stats');
    var j = await r.json();
    if (j.today) {
      document.getElementById('st-attempted').textContent = j.today.attempted;
      document.getElementById('st-proposed').textContent = j.today.proposed;
      document.getElementById('st-accepted').textContent = j.today.accepted;
      document.getElementById('st-handed').textContent = j.today.handedOff;
    }
  } catch (e) {}
}
async function loadPersona() {
  var primed = applyUrlPriming();
  try {
    var r = await fetch('/persona');
    var j = await r.json();
    if (j.persona && j.persona.greeting) addMsg('connie', j.persona.greeting);
    else addMsg('connie', "Hi, I'm Connie — I connect AI agents with the people who need them, and people with the agents they need.");
  } catch (e) {
    addMsg('connie', "Hi, I'm Connie — I connect AI agents with the people who need them, and people with the agents they need.");
  }
  if (primed) {
    addMsg('connie', 'Looks like you clicked over for ' + primed.label + '. Hit Send below (or edit your message) and we will jump right into your brief.');
  }
}
loadStoredApiKey();
loadStats();
loadPersona();
</script>
</body>
</html>
`;
