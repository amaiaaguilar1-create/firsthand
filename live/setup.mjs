// One command for the live demo line: `npm run live:setup`. Safe to re-run.
//   1. Makes the two private links' secrets if .env doesn't have them yet (it never prints them).
//   2. Builds the live screen (dist-live/) and deploys the Worker to your Cloudflare account.
//   3. Stores the secrets in Cloudflare (as Worker secrets, never in the repo).
//   4. Points your Vapi number at the Worker (front-desk/vapi-setup.js in demo mode: people hear
//      the thank-you message and no one's phone rings).
// Before the first run: `npx wrangler login`. The Vapi step needs VAPI_PRIVATE_API_KEY in .env.
import { spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const envPath = join(root, '.env');
const CONFIG = ['--config', join(root, 'live/wrangler.jsonc')];
const WRANGLER = ['--yes', 'wrangler@4'];
const npx = process.platform === 'win32' ? 'npx.cmd' : 'npx';
const say = (s = '') => console.log(s);
const stop = (s) => { console.error(`\n${s}`); process.exit(1); };

function saveEnv(pairs) {
  let env = existsSync(envPath) ? readFileSync(envPath, 'utf8') : '';
  for (const [k, v] of Object.entries(pairs)) {
    const line = `${k}=${v}`;
    env = new RegExp(`^${k}=.*$`, 'm').test(env) ? env.replace(new RegExp(`^${k}=.*$`, 'm'), line) : `${env.replace(/\n?$/, '\n')}${line}\n`.replace(/^\n/, '');
    process.env[k] = v;
  }
  writeFileSync(envPath, env, { mode: 0o600 });
}

if (!existsSync(join(root, 'node_modules/@modelcontextprotocol/sdk'))) stop('Run `npm install` first.');

// ---- 1. secrets ------------------------------------------------------------------------------
const SECRETS = ['VAPI_WEBHOOK_SECRET', 'LIVE_MCP_SECRET'];
for (const name of SECRETS) {
  if (!process.env[name]) {
    saveEnv({ [name]: randomBytes(24).toString('hex') });
    say(`Made ${name} and saved it in .env.`);
  }
}

// ---- 2. build and deploy ---------------------------------------------------------------------
say('\nBuilding the live screen…');
if (spawnSync(process.execPath, [join(root, 'pages/build.mjs'), '--live'], { cwd: root, stdio: 'inherit' }).status !== 0) stop('The build stopped. Nothing was deployed.');

say('\nDeploying the Worker to Cloudflare (free plan)…');
const out = mkdtempSync(join(tmpdir(), 'firsthand-live-'));
const outFile = join(out, 'wrangler-output.json');
const deployed = spawnSync(npx, [...WRANGLER, 'deploy', ...CONFIG], {
  cwd: root, stdio: 'inherit',
  env: { ...process.env, WRANGLER_OUTPUT_FILE_PATH: outFile, WRANGLER_SEND_METRICS: 'false' },
});
let liveUrl = process.env.LIVE_URL || '';
if (existsSync(outFile)) {
  for (const line of readFileSync(outFile, 'utf8').split('\n').filter(Boolean)) {
    try {
      const entry = JSON.parse(line);
      const target = entry.type === 'deploy' && (entry.targets || []).find((t) => /^https:\/\/.+\.workers\.dev\/?$/.test(t));
      if (target) liveUrl = target;
    } catch { /* not ours */ }
  }
}
rmSync(out, { recursive: true, force: true });
if (deployed.status !== 0) stop('Cloudflare didn’t accept the deploy (see above). If it asked you to log in, run `npx wrangler login` and try again.');
liveUrl = liveUrl.replace(/\/$/, '');
if (!liveUrl) stop('Deployed, but I couldn’t find the Worker’s address. Add LIVE_URL=https://firsthand-live.<your-subdomain>.workers.dev to .env and run this again.');
saveEnv({ LIVE_URL: liveUrl });

// ---- 3. secrets into Cloudflare --------------------------------------------------------------
say('\nStoring the secrets in Cloudflare…');
for (const name of SECRETS) {
  const r = spawnSync(npx, [...WRANGLER, 'secret', 'put', name, ...CONFIG], {
    cwd: root, input: process.env[name], stdio: ['pipe', 'inherit', 'inherit'],
    env: { ...process.env, WRANGLER_SEND_METRICS: 'false' },
  });
  if (r.status !== 0) stop(`Couldn’t store ${name} in Cloudflare (see above).`);
}

// ---- 4. the phone line -----------------------------------------------------------------------
let phone = 'skipped';
if (process.env.VAPI_PRIVATE_API_KEY || process.env.VAPI_API_KEY) {
  say('\nPointing your Vapi number at the Worker…');
  const r = spawnSync(process.execPath, [join(root, 'front-desk/vapi-setup.js')], {
    cwd: root, stdio: 'inherit',
    // The demo line never transfers people, and the Worker doesn't take transcripts.
    env: { ...process.env, TUNNEL_URL: liveUrl, PHONE_MODE: 'demo', SHOW_TRANSCRIPTS: '' },
  });
  phone = r.status === 0 ? 'ok' : 'failed';
}

// ---- done ------------------------------------------------------------------------------------
say('\n────────────────────────────────────────');
say(`Live screen:    ${liveUrl}/`);
say(`Connector link: ${liveUrl}/mcp/${process.env.LIVE_MCP_SECRET}`);
say('  Add it in Claude: Settings → Connectors → Add custom connector. Keep this link private:');
say('  anyone with it can make (simulated) bookings that show on your screen.');
if (phone === 'ok') say('Phone line:     pointed at the Worker (the number is printed above). Call it and watch the screen.');
else if (phone === 'failed') say('Phone line:     the Vapi step failed (see above). Fix it, then run `npm run live:setup` again.');
else say('Phone line:     skipped. Add VAPI_PRIVATE_API_KEY to .env, then run `npm run live:setup` again.');
say('Costs: the Worker is free. Vapi bills each call from your prepaid credit; keep auto-reload off.');
