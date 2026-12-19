// Builds the front end without the Node server, then checks every built file for phone numbers
// and secrets, and fails if it finds any. No dependencies, so CI needs no npm install.
//   node pages/build.mjs          the browser demo for GitHub Pages, into dist/: front-desk/public
//                                 plus an in-browser stand-in for the server (pages/demo-backend.js)
//   node pages/build.mjs --live   the screen for the live demo line, into dist-live/: the same
//                                 front end, talking to live/worker.js (see npm run live:setup)
import { cpSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { business } from '../front-desk/data.js';

const root = fileURLToPath(new URL('..', import.meta.url));
const at = (...p) => join(root, ...p);
const LIVE = process.argv.includes('--live');
const out = at(LIVE ? 'dist-live' : 'dist');
const read = (p) => readFileSync(p, 'utf8');
const REPO_URL = 'https://github.com/amaiaaguilar1-create/firsthand';
const SERVER_ONLY_URL = `${REPO_URL}#what-runs-only-on-the-server`;
const FAVICON = `data:image/svg+xml,${encodeURIComponent("<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 32 32'><circle cx='16' cy='16' r='13' fill='#C8432B'/></svg>")}`;

// Replace each `from` exactly once, and stop the build if the source page has changed under us.
function edit(file, pairs) {
  let text = read(file);
  for (const [from, to] of pairs) {
    if (!text.includes(from)) throw new Error(`${relative(root, file)}: can't find ${JSON.stringify(from)}`);
    text = text.replace(from, () => to);
  }
  writeFileSync(file, text);
}

// ---- copy the front end ----------------------------------------------------------------------
rmSync(out, { recursive: true, force: true });
cpSync(at('front-desk/public'), out, { recursive: true });
cpSync(at('pages/demo.css'), join(out, 'demo.css'));
cpSync(at('pages/demo-ui.js'), join(out, 'demo-ui.js'));

// The in-browser backend: the server's demo data (front-desk/data.js), the routes
// (pages/demo-backend.js) and the fetch() stand-in (pages/demo-fetch.js). It's a classic script,
// so it runs before app.js and stage.js make their first request.
function inline(file, imports = []) {
  let text = read(at(file));
  for (const line of imports) {
    if (!text.includes(line)) throw new Error(`${file}: can't find ${JSON.stringify(line)}`);
    text = text.replace(line, '');
  }
  text = text.replace(/^export /gm, '');
  if (/^\s*(import|export)\b/m.test(text)) throw new Error(`${file} has an import or export the build can't inline`);
  return text;
}
if (!LIVE) {
  writeFileSync(join(out, 'demo-backend.js'), [
    '// Built by pages/build.mjs from front-desk/data.js, pages/demo-backend.js and pages/demo-fetch.js. Edit those, not this.',
    '(() => {',
    "'use strict';",
    inline('front-desk/data.js'),
    inline('pages/demo-backend.js', ["import { business, callbackBy, clock, defaultRules, freshCalls, kpis, newId } from '../front-desk/data.js';"]),
    inline('pages/demo-fetch.js'),
    '})();',
    '',
  ].join('\n'));
}

// ---- the live screen -------------------------------------------------------------------------
const keys = `
  <div class="demo-keys" role="group" aria-label="Stage controls">
    <button type="button" data-key="h">Person calls<kbd>H</kbd></button>
    <button type="button" data-key="a">Agent books<kbd>A</kbd></button>
    <button type="button" data-key="s">Sales bot<kbd>S</kbd></button>
    <button type="button" data-key="r">Reset<kbd>R</kbd></button>
    <button type="button" data-key="m" aria-pressed="false">Mute<kbd>M</kbd></button>
  </div>`;
const liveBanner = `
<aside class="demo-bar" id="demoBar" aria-label="About this demo">
  <p><b>Live demo line.</b> Calls to the demo line and bookings made through the Firsthand connector show up here as they happen. People hear a thank-you message and no one’s phone rings; AI agents get the booking lane. Payments are simulated. The buttons run rehearsals. The demo business’s page: <a href="rivera-plumbing/">Rivera Plumbing</a>.</p>${keys}
</aside>`;
const banner = LIVE ? liveBanner : `
<aside class="demo-bar" id="demoBar" aria-label="About this demo">
  <p><b>Browser demo.</b> Calls run in this tab: payments are simulated and the assistant’s replies are scripted. The phone line, the MCP connector and the A2A endpoints run in the <a href="${SERVER_ONLY_URL}" target="_blank" rel="noopener">server version</a>. Also see the demo business’s <a href="rivera-plumbing/">Rivera Plumbing page</a>.</p>
${keys}
</aside>`;

// The live screen polls a Worker on Cloudflare's free plan (100,000 requests a day), so it asks
// less often than the server version's screen.
const liveConfig = '<script>window.FIRSTHAND_POLL_MS = 1000; window.FIRSTHAND_TALLY_MS = 5000;</script>';

edit(join(out, 'index.html'), [
  ['<title>Firsthand</title>', `<title>Firsthand</title>
<meta name="description" content="Firsthand keeps the call human: people reach the owner, AI agents book and pay in seconds, and bots stay out. ${LIVE ? 'The live demo line.' : 'A browser demo.'}">
<link rel="icon" href="${FAVICON}">${LIVE ? '\n<meta name="robots" content="noindex">' : ''}`],
  ['<link rel="stylesheet" href="theme.css">', '<link rel="stylesheet" href="theme.css">\n<link rel="stylesheet" href="demo.css">'],
  ['</header>', `</header>${banner}`],
  ['<script src="app.js"></script>', `${LIVE ? liveConfig : '<script src="demo-backend.js"></script>'}\n<script src="app.js"></script>`],
  ['<script src="stage.js"></script>', '<script src="stage.js"></script>\n<script src="demo-ui.js"></script>'],
]);

// ---- the demo business page ------------------------------------------------------------------
edit(join(out, 'rivera-plumbing/index.html'), LIVE ? [
  ['<meta name="description"', `<link rel="icon" href="${FAVICON}">\n<meta name="robots" content="noindex">\n<meta name="description"`],
  ['agent card</a>.</p>', `agent card</a>.</p>
    <p>On the demo line, people who call hear a thank-you message instead, so no one’s phone rings. Calls to the demo line and bookings made through the Firsthand connector show up on the <a href="../">live screen</a>. Payments are simulated.</p>`],
] : [
  ['<meta name="description"', `<link rel="icon" href="${FAVICON}">\n<meta name="description"`],
  ['href="/.well-known/agent-card.json"', 'href="../agent-card.json"'],
  ['agent card</a>.</p>', `agent card</a>.</p>
    <p>On this demo site, agent bookings run as a simulation in the <a href="../">Firsthand browser demo</a>. The agent connector runs in the <a href="${SERVER_ONLY_URL}">server version</a>.</p>`],
]);

// The live Worker serves its own card at /.well-known/agent-card.json and sets these headers on
// its static files too.
if (LIVE) writeFileSync(join(out, '_headers'), '/*\n  X-Content-Type-Options: nosniff\n  Referrer-Policy: no-referrer\n');

// A static copy of the card the server publishes at /.well-known/agent-card.json. (Pages
// artifacts skip dot-folders, so it sits at the site root.)
if (!LIVE) writeFileSync(join(out, 'agent-card.json'), `${JSON.stringify({
  name: `${business.name} front desk`,
  description: `Books plumbing and HVAC visits. Agents post a $${business.holdUsd.toFixed(2)} refundable USDC hold on Monad; bookings need a $${business.depositUsd} deposit.`,
  version: '0.1.0',
  supportedInterfaces: [{ url: 'http://localhost:3000/a2a', protocolBinding: 'HTTP+JSON', protocolVersion: '1.0' }],
  capabilities: { streaming: false },
  defaultInputModes: ['application/json'],
  defaultOutputModes: ['application/json'],
  skills: [{ id: 'book-visit', name: 'Book a visit', description: 'Quote, hold a slot, collect a deposit', tags: ['booking', 'deposit', 'x402'] }],
  demo_note: `A copy of the card the server version publishes. The /a2a endpoints run only there: ${SERVER_ONLY_URL}`,
}, null, 2)}\n`);

// ---- check the output before anything is published --------------------------------------------
const files = [];
(function walk(dir) {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p); else files.push(p);
  }
})(out);

const PHONE = /(?:\+?1[\s.-]?)?\(?\b[2-9]\d{2}\)?[\s.-]\d{3}[\s.-]\d{4}\b|\+1\d{10}\b|\b1?[2-9]\d{9}\b/g;
const FICTIONAL = /555[\s.-]?01\d\d$/;   // 555-0100 to 555-0199 are reserved for fiction
const SECRETS = [
  [/0x[0-9a-fA-F]{64}\b/, 'a 64-hex value (a private key or a transaction hash)'],
  [/sk-ant-[\w-]{10,}/, 'an Anthropic API key'],
  [/AIza[\w-]{30,}/, 'a Google API key'],
  [/\bgh[pousr]_[A-Za-z0-9]{30,}/, 'a GitHub token'],
  [/-----BEGIN [A-Z ]*PRIVATE KEY-----/, 'a PEM private key'],
  [/\b(?:PRIVATE_KEY|API_KEY|WEBHOOK_SECRET|MCP_TOKEN)\b\s*[=:]\s*['"]?[\w-]{12,}/, 'a secret value'],
];
const problems = [];
for (const file of files) {
  const name = relative(out, file);
  if (/(^|\/)\.env|\.pem$|\.key$/i.test(name)) problems.push(`${name}: secret-looking file name`);
  const text = read(file);
  for (const m of text.matchAll(PHONE)) if (!FICTIONAL.test(m[0])) problems.push(`${name}: phone number ${m[0]}`);
  for (const [re, what] of SECRETS) if (re.test(text)) problems.push(`${name}: ${what}`);
}
if (problems.length) {
  console.error(`Build stopped. ${relative(root, out)}/ must not contain these:\n  ${problems.join('\n  ')}`);
  process.exit(1);
}

console.log(`Built ${relative(root, out)}/ (${files.length} files). No phone numbers or secrets found.`);
for (const f of files) console.log(`  ${relative(out, f)}`);
