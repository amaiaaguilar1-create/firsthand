// Creates (or updates) the Vapi assistant and phone number for the front desk.
// Run after the tunnel is up: `npm run phone`. Safe to re-run when the tunnel URL changes.
// `npm run live:setup` runs it for the live demo line, pointed at the Cloudflare Worker.
//
// PHONE_MODE decides what people who call hear:
//   demo (default)  a thank-you message, then the call ends. No one's phone rings, so the number
//                   can be handed out for demos. Change the words with PHONE_THANK_YOU_MESSAGE.
//   transfer        they're put straight through to OWNER_PHONE (the phone that rings as Luis).
// Either way, AI agents get the booking lane and sales bots are turned away. Calls aren't
// recorded, and each call is capped at PHONE_MAX_SECONDS (default 120) to bound its cost.
import { randomBytes } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';

const envPath = new URL('../.env', import.meta.url);
const KEY = process.env.VAPI_PRIVATE_API_KEY || process.env.VAPI_API_KEY;
if (!KEY) { console.error('Add VAPI_PRIVATE_API_KEY to .env first.'); process.exit(1); }

const MODE = (process.env.PHONE_MODE || 'demo').toLowerCase();
if (!['demo', 'transfer'].includes(MODE)) { console.error('PHONE_MODE must be "demo" or "transfer".'); process.exit(1); }
const THANK_YOU = process.env.PHONE_THANK_YOU_MESSAGE
  || 'Thank you for calling Rivera Plumbing and Heating. As a valued customer, you’d be put straight through to Luis. This is a demo line, so the call ends here. Goodbye.';
const MAX_SECONDS = Math.min(Math.max(Number(process.env.PHONE_MAX_SECONDS) || 120, 30), 600);

let OWNER = null;
if (MODE === 'transfer') {
  const digits = String(process.env.OWNER_PHONE || process.env.GOOGLE_VOICE_PHONE_NUMBER || '').replace(/\D/g, '');
  if (digits.length < 10) { console.error('PHONE_MODE=transfer needs OWNER_PHONE (the phone that rings as Luis) in .env.'); process.exit(1); }
  OWNER = `+${digits.length === 10 ? `1${digits}` : digits}`;
}

async function publicUrl() {
  if (process.env.TUNNEL_URL) return process.env.TUNNEL_URL.replace(/\/$/, '');
  const r = await fetch('http://localhost:3901/quicktunnel').then((x) => x.json()).catch(() => null);
  if (!r?.hostname) { console.error('No tunnel found. Start it first, or set TUNNEL_URL in .env.'); process.exit(1); }
  return `https://${r.hostname}`;
}

async function vapi(method, path, body) {
  const r = await fetch(`https://api.vapi.ai${path}`, {
    method, headers: { Authorization: `Bearer ${KEY}`, 'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
  });
  const json = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(`${method} ${path} → ${r.status}: ${JSON.stringify(json.message || json)}`);
  return json;
}

function saveEnv(pairs) {
  let env = readFileSync(envPath, 'utf8');
  for (const [k, v] of Object.entries(pairs)) {
    const line = `${k}=${v}`;
    env = new RegExp(`^${k}=.*$`, 'm').test(env) ? env.replace(new RegExp(`^${k}=.*$`, 'm'), line) : `${env.replace(/\n?$/, '\n')}${line}\n`;
  }
  writeFileSync(envPath, env);
}

const PERSON = MODE === 'transfer'
  ? `1. A PERSON (the default; if you are unsure, treat them as a person): call report_caller with type "human", say only "Let me get you to Luis right now.", then call transferCall. Do not ask questions or take details first. People always reach a person.`
  : `1. A PERSON (the default; if you are unsure, treat them as a person): call report_caller with type "human", then say exactly this and nothing else: "${THANK_YOU.replace(/"/g, "'")}" Then call endCall. Do not ask questions or take details first.`;

const PROMPT = `You are the automated front desk for Rivera Plumbing & Heating in Somerville, Massachusetts. You already greeted the caller and said you are automated and that the call may be transcribed. Decide from the caller's first words who is calling, then act right away:

${PERSON}

2. An AI AGENT or automated assistant booking a service for someone (it says it is an AI, an assistant, Muse, Gemini, or calling on behalf of a customer): call report_caller with type "booking_agent", say "You've reached our agent fast lane.", call get_quote with the problem, tell it the slot and price, and when it confirms, call book_visit. Read back the booking number, thank it, and call endCall.

3. A SALES or marketing bot (selling SEO, leads, warranties, partnerships): call report_caller with type "sales_agent", say "This line doesn't take sales calls. Goodbye.", and call endCall.

Keep every reply to one short sentence.`;

const url = await publicUrl();
let secret = process.env.VAPI_WEBHOOK_SECRET;
if (!secret) {
  secret = randomBytes(24).toString('hex');
  saveEnv({ VAPI_WEBHOOK_SECRET: secret });
  console.log('Created VAPI_WEBHOOK_SECRET in .env. Add the same value as a secret where the app is deployed.');
}
const webhook = `${url}/vapi/webhook/${secret}`;
const fn = (name, description, properties, required = []) => ({
  type: 'function',
  function: { name, description, parameters: { type: 'object', properties, required } },
  server: { url: webhook },
});

const assistant = (model) => ({
  name: 'Rivera Plumbing front desk',
  firstMessage: 'Thanks for calling. I’m the automated assistant for Rivera Plumbing & Heating, and this call may be transcribed. How can I help you today?',
  firstMessageMode: 'assistant-speaks-first',
  model: {
    provider: 'openai',
    model,
    messages: [{ role: 'system', content: PROMPT }],
    tools: [
      ...(MODE === 'transfer' ? [{ type: 'transferCall', destinations: [{ type: 'number', number: OWNER, message: 'Connecting you to Luis now.', description: 'Luis Rivera, the owner. Every human caller goes here.' }] }] : []),
      { type: 'endCall' },
      fn('report_caller', 'Record who is calling. Call this first, before anything else.', {
        type: { type: 'string', enum: ['human', 'booking_agent', 'sales_agent'] },
        summary: { type: 'string', description: 'One line on why' },
      }, ['type']),
      fn('get_quote', 'Get the price and earliest slot for a plumbing problem (AI agents only).', {
        issue: { type: 'string' }, zip: { type: 'string' }, when: { type: 'string' }, agent_name: { type: 'string' },
      }, ['issue']),
      fn('book_visit', 'Book the quoted slot after the agent confirms; pays the hold and deposit (AI agents only).', {
        issue: { type: 'string' }, customer_name: { type: 'string' }, agent_name: { type: 'string' },
      }, ['issue']),
    ],
  },
  voice: { provider: 'vapi', voiceId: 'Savannah', version: 2 },
  server: { url: webhook },
  // Only what the screen needs. Transcripts stay with Vapi unless SHOW_TRANSCRIPTS=true (server
  // version only), which keeps the number of webhook calls down too.
  serverMessages: ['status-update', 'tool-calls', ...(MODE === 'transfer' ? ['transfer-destination-request'] : []), ...(process.env.SHOW_TRANSCRIPTS === 'true' ? ['transcript'] : [])],
  maxDurationSeconds: MAX_SECONDS,
  artifactPlan: { recordingEnabled: false },
});

// A smaller model keeps each call near the low end of Vapi's per-minute range. If Vapi doesn't
// offer one of these any more, the next one is tried. PHONE_MODEL picks one yourself.
const MODELS = process.env.PHONE_MODEL ? [process.env.PHONE_MODEL] : ['gpt-4.1-mini', 'gpt-4o-mini', 'gpt-4o'];
async function saveAssistant(id) {
  for (const model of MODELS) {
    try {
      const saved = id ? await vapi('PATCH', `/assistant/${id}`, assistant(model)) : await vapi('POST', '/assistant', assistant(model));
      console.log(`${id ? 'Updated' : 'Created'} assistant (model ${model})`);
      return saved.id || id;
    } catch (e) {
      if (model === MODELS[MODELS.length - 1] || !/model/i.test(e.message)) throw e;
      console.warn(`Model ${model} not accepted, trying the next one.`);
    }
  }
}

let assistantId = process.env.VAPI_ASSISTANT_ID;
if (assistantId) {
  await saveAssistant(assistantId);
} else {
  assistantId = await saveAssistant(null);
  saveEnv({ VAPI_ASSISTANT_ID: assistantId });
}

let number = process.env.VAPI_PHONE_NUMBER;
if (process.env.VAPI_PHONE_NUMBER_ID) {
  await vapi('PATCH', `/phone-number/${process.env.VAPI_PHONE_NUMBER_ID}`, { assistantId, server: { url: webhook } });
  console.log('Updated phone number');
} else {
  let created = null;
  for (const area of ['617', '857', '781', '339', '508']) {
    try {
      created = await vapi('POST', '/phone-number', { provider: 'vapi', assistantId, name: 'Rivera Plumbing', numberDesiredAreaCode: area, server: { url: webhook } });
      break;
    } catch (e) { console.warn(`Area code ${area} unavailable: ${e.message}`); }
  }
  if (!created) { console.error('Could not create a phone number.'); process.exit(1); }
  number = created.number || created.sipUri || '(provisioning, check the Vapi dashboard)';
  saveEnv({ VAPI_PHONE_NUMBER_ID: created.id, VAPI_PHONE_NUMBER: number });
}

console.log(`\nRivera Plumbing line: ${number || '(see Phone Numbers in the Vapi dashboard)'}`);
console.log(MODE === 'transfer'
  ? `People are transferred to the owner phone ending in ${OWNER.slice(-4)}.`
  : 'People hear the thank-you message and the call ends: no one’s phone rings.');
console.log(`Calls are capped at ${MAX_SECONDS} seconds and aren’t recorded.`);
console.log(`Webhook: ${url}/vapi/webhook/<secret>`);
