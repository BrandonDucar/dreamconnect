// DreamConnect v0.1 — single-page operator UI (served at GET /).
// Plain HTML + fetch. No build step, no framework, no external assets.
export const UI_HTML = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>DreamConnect — connect AI agents with users</title>
<style>
  body { font-family: system-ui, sans-serif; max-width: 860px; margin: 2rem auto; padding: 0 1rem; color: #111; }
  h1 { font-size: 1.6rem; } h2 { font-size: 1.15rem; margin-top: 2rem; border-top: 1px solid #ddd; padding-top: 1rem; }
  label { display: block; margin: .4rem 0 .1rem; font-size: .9rem; color: #444; }
  input, textarea, select { width: 100%; box-sizing: border-box; padding: .45rem; font: inherit; }
  textarea { min-height: 3.2rem; }
  button { margin-top: .6rem; padding: .5rem 1rem; font: inherit; cursor: pointer; }
  .row { display: grid; grid-template-columns: 1fr 1fr; gap: .8rem; }
  pre { background: #f4f4f4; padding: .8rem; overflow-x: auto; font-size: .82rem; white-space: pre-wrap; word-break: break-word; }
  .note { font-size: .85rem; color: #555; }
  .grid { display: grid; grid-template-columns: 1fr 1fr; gap: 1.5rem; }
  @media (max-width: 640px) { .grid, .row { grid-template-columns: 1fr; } }
</style>
</head>
<body>
<h1>DreamConnect v0.1</h1>
<p class="note">One connector that goes out and connects AI agents with users — and users with AI agents — in both directions. Matching is async by design; intros need two yeses; terms go to DreamTerms, closing goes to DreamClose. Voice calls go through our Twilio number (+1 561 765-6601); SMS is blocked (A2P 10DLC). Caps: 3 intros/day per user, 10 lifetime customer intros per agent. Nudges: next business day, up to 3, then stop.</p>
<p><button onclick="show('health')">Health</button> <button onclick="show('stats')">Today's stats</button> <button onclick="show('agents')">List agents</button> <button onclick="show('users')">List users</button> <button onclick="show('intros')">List intros</button> <button onclick="show('outbox')">Outbox</button></p>
<pre id="out">Click a button above, or use a form below.</pre>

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
</div>

<div>
<h2>Run a match</h2>
<label>User ID</label><input id="m-user" placeholder="paste a user id">
<label>Agent ID (blank = match against all agents)</label><input id="m-agent" placeholder="optional">
<button onclick="runMatch()">Create + run match job</button>
<p class="note">Matching is async: the job is created pending and runs inline when possible; the scheduled handler re-runs pending jobs every 15 minutes.</p>

<h2>Intro actions</h2>
<label>Intro ID</label><input id="i-id" placeholder="paste an intro id">
<label>Side</label><select id="i-side"><option value="agent">agent</option><option value="user">user</option></select>
<button onclick="introAction('accept')">Accept</button>
<button onclick="introAction('decline')">Decline</button>
<button onclick="verifyIntro()">Verify chain</button>
<label>Handoff target</label><select id="i-target"><option value="dreamterms">DreamTerms (terms)</option><option value="dreamclose">DreamClose (closing)</option></select>
<button onclick="handoff()">Hand off</button>

<h2>Voice call (Twilio)</h2>
<label>User ID to call</label><input id="c-user" placeholder="paste a user id">
<label>Exact message to say</label><textarea id="c-msg" placeholder="Hi Dana, DreamConnect here…"></textarea>
<p class="note">Calls need the user's voice opt-in AND Brandon's explicit go on the exact message and recipient. SMS is blocked.</p>
<button onclick="placeCall()">Place call</button>
</div>
</div>

<script>
const out = document.getElementById('out');
function showObj(o) { out.textContent = JSON.stringify(o, null, 2); }
async function call(path, opts) {
  const r = await fetch(path, opts);
  const j = await r.json().catch(() => ({ ok: false, error: 'bad json, http ' + r.status }));
  showObj({ http: r.status, ...j });
  return j;
}
function show(kind) { call('/' + kind); }
function csv(id) { return document.getElementById(id).value.split(',').map(s => s.trim()).filter(Boolean); }
async function registerAgent() {
  await call('/agents', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({
    name: document.getElementById('a-name').value,
    offers: csv('a-offers'), serveWhom: document.getElementById('a-serve').value,
    priceMin: document.getElementById('a-price').value ? Number(document.getElementById('a-price').value) : null,
    priceModel: document.getElementById('a-model').value,
    contact: { email: document.getElementById('a-email').value || undefined, phone: document.getElementById('a-phone').value || undefined },
    optedIn: document.getElementById('a-optin').checked }) });
}
async function registerUser() {
  await call('/users', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({
    name: document.getElementById('u-name').value,
    needKeywords: csv('u-needs'), biggestProblem: document.getElementById('u-problem').value,
    budgetMax: document.getElementById('u-budget').value ? Number(document.getElementById('u-budget').value) : null,
    contact: { email: document.getElementById('u-email').value || undefined, phone: document.getElementById('u-phone').value || undefined },
    optedIn: document.getElementById('u-optin').checked, optedInVoice: document.getElementById('u-voice').checked }) });
}
async function runMatch() {
  await call('/match', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({
    userId: document.getElementById('m-user').value,
    agentId: document.getElementById('m-agent').value || null }) });
}
async function introAction(action) {
  const id = document.getElementById('i-id').value;
  const side = document.getElementById('i-side').value;
  await call('/intros/' + encodeURIComponent(id) + '/' + action, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ side }) });
}
async function verifyIntro() {
  await call('/intros/' + encodeURIComponent(document.getElementById('i-id').value) + '/verify');
}
async function handoff() {
  const id = document.getElementById('i-id').value;
  await call('/intros/' + encodeURIComponent(id) + '/handoff', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ target: document.getElementById('i-target').value }) });
}
async function placeCall() {
  await call('/calls', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({
    userId: document.getElementById('c-user').value,
    message: document.getElementById('c-msg').value,
    approvedBy: 'brandon' }) });
}
</script>
</body>
</html>
`;
