// A server-free stand-in for the front desk (front-desk/server.js). Two builds use it:
// - The browser demo on GitHub Pages (pages/build.mjs inlines it, with pages/demo-fetch.js
//   answering the page's own /api/* calls). Each visitor gets their own demo, and a reload starts
//   it fresh.
// - The live demo line (live/worker.js runs it inside one Cloudflare Durable Object), where real
//   phone calls (Vapi) and real agents (the MCP connector) show up on a shared screen.
//
// How it differs from the server:
// - Payments are always simulated and labelled that way: no wallets, no chain calls, no
//   transaction hashes, no QR codes.
// - The assistant's replies to people are scripted: no LLM and no API keys.
// - On the live demo line, people who call hear a thank-you message and the call ends: no one's
//   phone rings. The caller's number is never stored or shown.
// - The A2A endpoints need the server; in the browser demo so do the phone line and the MCP
//   connector. Those answer 501 with a link to the server version.
//
// The routes mirror front-desk/server.js: when you change one there, change it here too.
import { business, callbackBy, clock, defaultRules, freshCalls, kpis, newId } from '../front-desk/data.js';

const REPO_URL = 'https://github.com/amaiaaguilar1-create/firsthand';
const SERVER_ONLY_URL = `${REPO_URL}#what-runs-only-on-the-server`;
const NETWORK = 'eip155:10143';
const PAY_TO = '0x0000000000000000000000000000000000000000';   // the server's default when no wallet is set
const clip = (s, n = 80) => String(s ?? '').slice(0, n);
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

// mode: 'browser-demo' (GitHub Pages) or 'live' (the demo phone line on Cloudflare)
export function createBackend({ mode = 'browser-demo' } = {}) {
  const live = mode === 'live';
  const SIMULATED = live ? 'Demo line: payments are simulated' : 'Browser demo: payments are simulated';

  // ---- state -------------------------------------------------------------------------------
  let calls = freshCalls();
  let rules = defaultRules();
  const humanCalls = new Map();   // callId -> { messages, logId, urgent, callbackBy }
  const runs = new Map();         // runId -> { kind, t0, events, done, simulated, payments, booking, note }
  const latest = {};              // kind -> latest run id (the stage follows these)
  const phoneRuns = new Map();    // Vapi call id -> run

  const MAX_RUNS = 200, MAX_CALLS = 300, MAX_HUMAN_CALLS = 200, MAX_PHONE_RUNS = 200;
  function capMap(map, max) { while (map.size > max) map.delete(map.keys().next().value); }
  function pushCall(c) { calls.push(c); if (calls.length > MAX_CALLS) calls.splice(10, calls.length - MAX_CALLS); }

  function emit(run, dir, label, json, extra = {}) {
    if (!run) return;
    run.events.push({ tMs: Date.now() - run.t0, dir, label, json, ...extra });
  }

  function newRun(kind, extra = {}) {
    const id = newId('run');
    const run = { id, kind, t0: Date.now(), events: [], done: false, simulated: false, payments: [], agentName: 'Google Gemini', source: 'demo', ...extra };
    runs.set(id, run); capMap(runs, MAX_RUNS);
    latest[kind] = id;
    return run;
  }

  // ---- the booking agent (always simulated here) -------------------------------------------
  const agentCard = () => ({
    name: `${business.name} front desk`,
    description: `Books plumbing and HVAC visits. Agents post a $${business.holdUsd.toFixed(2)} refundable USDC hold on Monad; bookings need a $${business.depositUsd} deposit.`,
    version: '0.1.0',
    supportedInterfaces: [{ url: 'http://localhost:3000/a2a', protocolBinding: 'HTTP+JSON', protocolVersion: '1.0' }],
    capabilities: { streaming: false },
    defaultInputModes: ['application/json'],
    defaultOutputModes: ['application/json'],
    skills: [{ id: 'book-visit', name: 'Book a visit', description: 'Quote, hold a slot, collect a deposit', tags: ['booking', 'deposit', 'x402'] }],
    demo_note: `The card the server version publishes. The /a2a endpoints run only there: ${SERVER_ONLY_URL}`,
  });

  function offer() {
    return rules.holdForHumans
      ? { slot: business.slots.open, diagnostic_fee_usd: business.visitFeeUsd, policy_note: `${business.slots.held.replace('Today ', '')} is held for human callers by the owner's rules` }
      : { slot: business.slots.held, diagnostic_fee_usd: business.visitFeeUsd };
  }

  function confirmBooking(run) {
    const o = offer();
    const body = { booking_id: 'RPH-1042', slot: o.slot, status: 'confirmed', ...(rules.agentHold ? { hold_refund: { amount_usd: business.holdUsd } } : {}) };
    pushCall({
      id: newId('c'), time: clock(), caller: `${clip(run.agentName || 'AI agent', 40)} for a homeowner`, type: 'booking_agent',
      outcome: `Booked ${o.slot.toLowerCase()}`, visitUsd: business.visitFeeUsd,
      depositUsd: rules.agentDeposit ? business.depositUsd : 0, receiptUrl: null, live: true,
    });
    emit(run, 'out', `Booking confirmed · ${body.booking_id} · ${o.slot}`, body);
    return body;
  }

  const DEFAULT_REQUEST = { issue: 'kitchen sink leak', zip: '02144', window: 'today', max_price_usd: 150 };

  // The server's labelled simulation, following the owner's rules for the hold and the deposit
  // the way the live payment path does. Resolves once the booking is confirmed; the hold refund
  // follows a moment later.
  //   intro: the A key's full exchange (agent card, hello). quoted: the connector already sent
  //   the request and the offer, so they aren't repeated.
  async function payAndBook(run, { intro = true, quoted = false, request = DEFAULT_REQUEST } = {}) {
    run.simulated = true;
    run.note = SIMULATED;
    const sim = { tx: null, simulated: true };
    const hold = rules.agentHold, deposit = rules.agentDeposit;
    const o = offer();
    const steps = [];
    if (intro) {
      const hello = { agent: run.agentName, on_behalf_of: 'homeowner, Somerville MA 02144', intent: 'book_service' };
      steps.push(
        [120, 'out', 'Served our agent card', agentCard()],
        [140, 'in', `Hello from ${run.agentName}, booking for a homeowner`, hello],
      );
    }
    if (hold) {
      steps.push(
        [120, 'out', `Booking agent · refundable hold required: $${business.holdUsd.toFixed(2)} (HTTP 402)`, { classification: 'booking_agent', payment_required: { amount_usd: business.holdUsd, purpose: 'refundable_hold', asset: 'USDC', network: NETWORK, pay_to: PAY_TO } }],
        [520, 'in', `Hold paid · $${business.holdUsd.toFixed(2)} (simulated)`, sim],
        [100, 'out', 'Session open', { session_id: 'S-sim', classification: 'booking_agent' }],
      );
    } else {
      steps.push([120, 'out', 'Session open, no hold required', { session_id: 'S-sim', classification: 'booking_agent', note: 'Owner rules: no hold required' }]);
    }
    if (!quoted) steps.push([150, 'in', `Request: ${request.issue} · ${request.zip} · ${request.window}`, request]);
    if (deposit) {
      const required = { payment_required: { amount_usd: business.depositUsd, purpose: 'deposit', asset: 'USDC', network: NETWORK, pay_to: PAY_TO } };
      steps.push(
        quoted
          ? [150, 'out', `Deposit required: $${business.depositUsd} (HTTP 402)`, required]
          : [150, 'out', `Offer: ${o.slot} · $${o.diagnostic_fee_usd} visit · $${business.depositUsd} deposit required (HTTP 402)`, { offer: o, ...required }],
        [650, 'in', `Deposit paid · $${business.depositUsd}.00 (simulated)`, sim],
      );
    } else {
      steps.push(quoted
        ? [150, 'out', 'No deposit required: owner’s rules', null]
        : [150, 'out', `Offer: ${o.slot} · $${o.diagnostic_fee_usd} visit · no deposit required`, { offer: o }]);
    }
    for (const [gap, dir, label, json] of steps) {
      await wait(gap);
      emit(run, dir, label, json);
    }
    await wait(150);
    run.booking = confirmBooking(run);
    run.payments = deposit ? [{ purpose: 'deposit', amountUsd: business.depositUsd, settledMs: 650, simulated: true }] : [];
    (async () => {
      if (hold) {
        await wait(500);
        emit(run, 'out', `Hold refunded · $${business.holdUsd.toFixed(2)} (simulated)`, sim);
      }
      run.done = true;
    })();
    return run.booking;
  }

  // Rehearsal stand-in for a phone call from a person (the server's /api/phone/simulate). On the
  // live demo line it rehearses what real callers get: the thank-you message, then the call ends.
  async function simulatePhoneCall(run) {
    emit(run, 'in', `Incoming call from ${run.caller}`, null);
    await wait(700);
    emit(run, 'out', 'Answered: “Rivera Plumbing, automated assistant, this call may be transcribed.”', null);
    await wait(1600);
    emit(run, 'in', 'Caller: “Hi, there’s water coming out from under my kitchen sink.”', null, { transcript: true });
    await wait(500);
    run.classification = 'human';
    if (live) {
      emit(run, 'out', 'Person on the line', { type: 'human' }, { classification: 'human' });
      emit(run, 'out', 'Playing the thank-you message', null);
      pushCall({ id: newId('c'), time: clock(), caller: `Phone · ${run.caller}`, type: 'human', outcome: 'Demo line: thank-you message played', humanReached: false, live: true });
      await wait(3200);
      emit(run, 'out', 'Call ended', null);
      run.done = true;
      return;
    }
    emit(run, 'out', 'Person on the line: ringing Luis now', { type: 'human' }, { classification: 'human' });
    pushCall({ id: newId('c'), time: clock(), caller: `Phone · ${run.caller}`, type: 'human', outcome: 'Transferred live to Luis', humanReached: true, live: true });
    await wait(400);
    emit(run, 'out', 'Transferring to Luis…', null);
    await wait(2200);
    emit(run, 'out', 'Luis picked up · person to person', null, { connected: true });
    run.done = true;
  }

  // The sales bot, following the server's path: it asks for the owner and won't pay the hold.
  async function simulateSalesBot(run) {
    const hello = { agent: 'GrowthLeads outbound agent', on_behalf_of: 'GrowthLeads SEO agency', intent: 'sell_services', pitch: 'Get 3x more leads with our local SEO package' };
    emit(run, 'in', `Hello from ${hello.agent}: “${hello.pitch}”`, hello);
    await wait(150);
    if (rules.agentHold) {
      emit(run, 'out', `Sales agent · refundable hold required: $${business.holdUsd.toFixed(2)} (HTTP 402)`, { classification: 'sales_agent', payment_required: { amount_usd: business.holdUsd, purpose: 'refundable_hold', asset: 'USDC', network: NETWORK, pay_to: PAY_TO } }, { status: 402 });
    } else {
      emit(run, 'out', 'No hold required: sales bot gets through to the owner', { session_id: 'S-sim', classification: 'sales_agent', note: 'Owner rules: no hold required' });
    }
    await wait(550);
    const blocked = rules.agentHold;
    if (blocked) emit(run, 'in', 'Sales agent declined to pay the hold', { decision: 'Hold not paid: outbound sales bots do not pay to reach businesses' });
    emit(run, 'out', blocked ? 'Blocked: hold not paid · Luis never interrupted' : 'Sales bot reached the owner (hold rule is off)', { blocked });
    pushCall({ id: newId('c'), time: clock(), caller: 'GrowthLeads outbound agent', type: 'sales_agent', outcome: blocked ? 'Blocked: hold not paid' : 'Reached owner (no hold rule)', live: true });
    run.done = true;
  }

  // ---- real agents: the MCP connector and AI agents on the phone ----------------------------
  // Same hooks as front-desk/server.js (agentHooks), with simulated payments. A phone call passes
  // its own run, so the whole call stays on one card.
  let mcpRun = null;
  const connector = {
    info: () => [
      `${business.name}, ${business.city}. Owner: ${business.owner}. Plumbing and heating repairs.`,
      `Diagnostic visit: $${business.visitFeeUsd}. Open slot: ${offer().slot}.`,
      `Agents book with a $${business.depositUsd} deposit (5¢ hold refunded). In this demo, payments are simulated.`,
    ].join('\n'),

    async quote(args = {}, { run } = {}) {
      const request = { issue: clip(args.issue || 'plumbing problem', 60), zip: clip(args.zip, 10), when: clip(args.when, 20) };
      if (run) {
        run.issue = request.issue;
      } else {
        const agentName = clip(args.agent_name || 'AI assistant', 40);
        run = newRun('booking', { agentName, source: 'mcp', issue: request.issue });
        mcpRun = run;
        emit(run, 'in', `${agentName} connected through our MCP connector`, { tool: 'get_quote' });
      }
      emit(run, 'in', `Request: ${request.issue}${request.zip ? ` · ${request.zip}` : ''}${request.when ? ` · ${request.when}` : ''}`, request);
      const o = offer();
      emit(run, 'out', `Offer: ${o.slot} · $${o.diagnostic_fee_usd} visit · waiting for the customer to confirm`, { offer: o });
      return { run, offer: o };
    },

    async book(args = {}, { run } = {}) {
      let quoted = Boolean(run);
      if (!run) {
        const recent = mcpRun && !mcpRun.done && !mcpRun.booking && Date.now() - mcpRun.t0 < 15 * 60000 ? mcpRun : null;
        quoted = Boolean(recent);
        run = recent || newRun('booking', { agentName: clip(args.agent_name || 'AI assistant', 40), source: 'mcp', issue: clip(args.issue || 'plumbing problem', 60) });
        if (!recent) emit(run, 'in', `${run.agentName} connected through our MCP connector`, { tool: 'book_visit' });
        emit(run, 'in', `Customer confirmed in ${run.agentName}: book it`, { tool: 'book_visit' });
        mcpRun = null;
      } else {
        emit(run, 'in', 'Agent confirmed: book it', { tool: 'book_visit' });
      }
      const request = { issue: run.issue || clip(args.issue, 60) || 'plumbing problem', zip: clip(args.zip || '02144', 10), window: clip(args.when || 'today', 20) };
      const booking = await payAndBook(run, { intro: false, quoted, request });
      return { run, booking, simulated: true };
    },
  };

  // ---- the live demo line: messages from Vapi (see front-desk/vapi-setup.js) ----------------
  // People hear a thank-you message and the call ends; AI agents get the booking lane; sales bots
  // are turned away. Nothing the caller says, and not their number, is stored or shown.
  function phoneRunFor(call) {
    const id = String(call?.id || 'unknown');
    if (!phoneRuns.has(id)) {
      const run = newRun('phone', { source: 'phone', caller: 'number hidden', callerHidden: true, classification: null, humanPath: 'message' });
      phoneRuns.set(id, run); capMap(phoneRuns, MAX_PHONE_RUNS);
      emit(run, 'in', 'Incoming call', null);
    }
    return phoneRuns.get(id);
  }

  async function phoneTool(run, name, args) {
    if (name === 'report_caller') {
      const type = ['human', 'booking_agent', 'sales_agent'].includes(args.type) ? args.type : 'human';
      if (run.classification) return 'noted';
      run.classification = type;
      if (type === 'human') {
        emit(run, 'out', 'Person on the line', { type }, { classification: type });
        emit(run, 'out', 'Playing the thank-you message', null);
        pushCall({ id: newId('c'), time: clock(), caller: 'Phone · number hidden', type, outcome: 'Demo line: thank-you message played', humanReached: false, live: true });
      } else if (type === 'booking_agent') {
        run.agentName = 'AI agent on the phone';
        emit(run, 'out', 'AI agent calling to book: fast lane', { type }, { classification: type });
      } else {
        emit(run, 'out', 'Sales bot: declined, Luis not interrupted', { type }, { classification: type });
        pushCall({ id: newId('c'), time: clock(), caller: 'Phone · sales bot', type, outcome: 'Blocked: sales call ended', live: true });
      }
      return 'noted';
    }
    if (name === 'get_quote') {
      const { offer: o } = await connector.quote(args, { run });
      return `${o.slot}, diagnostic visit $${o.diagnostic_fee_usd}.${o.policy_note ? ` ${o.policy_note}.` : ''} In this demo the hold and deposit are simulated.`;
    }
    if (name === 'book_visit') {
      if (run.booking) return `Already booked for ${run.booking.slot}.`;
      const { booking } = await connector.book(args, { run });
      return `Booked for ${booking.slot}, booking number ${booking.booking_id.split('').join(' ')}. The deposit is simulated in this demo.`;
    }
    return 'unknown tool';
  }

  async function phoneMessage(m = {}) {
    const run = phoneRunFor(m.call);
    if (m.type === 'tool-calls') {
      const results = [];
      for (const tc of m.toolCallList || []) {
        let args = tc.function?.arguments || {};
        if (typeof args === 'string') { try { args = JSON.parse(args); } catch { args = {}; } }
        try {
          results.push({ toolCallId: tc.id, result: await phoneTool(run, tc.function?.name, args) });
        } catch (e) {
          results.push({ toolCallId: tc.id, error: 'The front desk could not complete that.' });
        }
      }
      return { results };
    }
    if (m.type === 'status-update') {
      if (m.status === 'in-progress') emit(run, 'out', 'Answered: “Rivera Plumbing, automated assistant, this call may be transcribed.”', null);
      if (m.status === 'ended' && !run.ended) {
        run.ended = true;
        emit(run, 'out', run.classification ? 'Call ended' : 'Call ended before the caller was sorted', null);
        run.done = true;
      }
    }
    return { ok: true };
  }

  // ---- human lane (scripted replies, as on a server with no LLM key) ------------------------
  const GREETING = `Hi, you've reached Rivera Plumbing. Luis is on a job right now. I'm an automated assistant, and this call is transcribed so he gets your message. What can I pass on to him?`;

  function scriptedReply(text, call) {
    const t = text.toLowerCase();
    const urgentWords = /alone|78|elderly|worried|scared|flood|no heat|emergency|spreading/.test(t);
    const leak = /leak|water|sink|pipe|drip/.test(t);
    const thanks = /thank|bye|wait for/.test(t);
    if (thanks) return { reply: `You're welcome. Keep that valve closed, and Luis will call you by ${call.callbackBy || callbackBy(call.urgent)}. Take care.`, urgency: call.urgent ? 'high' : 'normal', issue: null, done: true };
    if (urgentWords) return { reply: `You won't be handling this alone. I've marked it urgent, Luis will call you back by ${callbackBy(true)}, and I'm texting you that now.`, urgency: 'high', issue: call.issue || 'Active leak under the kitchen sink', done: false };
    if (leak) return { reply: `I'm sorry, that sounds stressful. Open the cabinet under the sink and turn the valve clockwise until it stops; that shuts the water off. I'll get this to Luis right away.`, urgency: 'normal', issue: 'Active leak under the kitchen sink', done: false };
    return { reply: `Thank you, I've added that to your message for Luis. He'll call you back by ${callbackBy(call.urgent)}.`, urgency: call.urgent ? 'high' : 'normal', issue: null, done: false };
  }

  function humanStart() {
    const callId = newId('h');
    const log = { id: newId('c'), time: clock(), caller: 'Mrs. Alvarez · (617) 555-0142', type: 'human', outcome: 'Luis on a job: assistant taking a message', humanReached: false, live: true };
    pushCall(log);
    capMap(humanCalls, MAX_HUMAN_CALLS);
    humanCalls.set(callId, { messages: [{ role: 'assistant', text: GREETING }], logId: log.id, urgent: false, issue: null });
    return [200, { callId, greeting: GREETING, detection: { type: 'human', confidence: 0.96, reasons: ['no agent card or agent header', 'natural speech patterns'] } }];
  }

  function humanReply(body) {
    const call = humanCalls.get(body?.callId);
    const text = String(body?.text || '').slice(0, 500);
    if (!call || !text) return [400, { error: 'callId and text are required' }];
    call.messages.push({ role: 'user', text });
    const out = scriptedReply(text, call);
    call.messages.push({ role: 'assistant', text: out.reply });

    const becameUrgent = out.urgency === 'high' && !call.urgent;
    if (out.issue) call.issue = out.issue;
    if (out.urgency === 'high') call.urgent = true;
    if (becameUrgent || !call.callbackBy) call.callbackBy = callbackBy(call.urgent);

    const log = calls.find((c) => c.id === call.logId);
    if (log) {
      log.callback = { by: call.callbackBy, urgent: call.urgent, status: 'waiting', issue: call.issue || 'Plumbing issue' };
      log.outcome = `Message taken${call.urgent ? ' (URGENT)' : ''}: ${call.issue || 'plumbing issue'}`;
    }

    const cards = {};
    if (call.issue) cards.message = { urgent: call.urgent, text: `Mrs. Alvarez: ${call.issue.toLowerCase()}${call.urgent ? ', 78 and alone' : ''}.` };
    if (call.urgent) {
      cards.sms = `Rivera Plumbing: Luis will call you by ${call.callbackBy}. If water spreads, turn the valve under the sink clockwise.`;
      cards.queue = `Top of Luis's callback list · call back by ${call.callbackBy}`;
    }
    return [200, { reply: out.reply, urgency: out.urgency, callbackBy: call.callbackBy, cards, done: out.done, source: 'scripted' }];
  }

  function detect(body) {
    const { firstUtterance = '', headers = {} } = body || {};
    const reasons = [];
    let agent = false;
    if (headers['x-agent-card'] || /agent-card|\.well-known/.test(firstUtterance)) { agent = true; reasons.push('offered an agent card'); }
    if (/automated assistant|calling on behalf of|this call is from google|i'?m an ai/i.test(firstUtterance)) { agent = true; reasons.push('announced it is automated'); }
    if (!agent) return [200, { type: 'human', confidence: 0.9, reasons: ['no agent signals'] }];
    const sales = /offer|services|partnership|seo|warranty|leads|marketing/i.test(firstUtterance);
    const confidence = reasons.length > 1 ? 0.97 : 0.85;
    if (confidence < 0.8) return [200, { type: 'human', confidence, reasons: [...reasons, 'below 0.8: treated as human'] }];
    return [200, { type: sales ? 'sales_agent' : 'booking_agent', confidence, reasons: [...reasons, sales ? 'intent: selling' : 'intent: book a service'] }];
  }

  // ---- routes (same paths as front-desk/server.js) -----------------------------------------
  const serverOnly = (what) => [501, { error: `${what} runs only in the server version of Firsthand.`, details: SERVER_ONLY_URL }];
  const notFound = () => [404, { error: 'Not found' }];

  const ROUTES = [
    ['POST', /^\/api\/agent\/start$/, () => { const run = newRun('booking'); payAndBook(run); return [200, { runId: run.id }]; }],
    ['POST', /^\/api\/phone\/simulate$/, () => { const run = newRun('phone', { source: 'simulated', caller: '(617) 555-0142', classification: null, ...(live ? { humanPath: 'message' } : {}) }); simulatePhoneCall(run); return [200, { runId: run.id }]; }],
    ['POST', /^\/api\/salesbot\/start$/, () => { const run = newRun('sales'); run.simulated = true; simulateSalesBot(run); return [200, { runId: run.id }]; }],
    ['GET', /^\/api\/live$/, () => [200, latest]],
    ['GET', /^\/api\/run\/([^/]+)$/, (m) => {
      const run = runs.get(decodeURIComponent(m[1]));
      return run ? [200, { ...run, elapsedMs: Date.now() - run.t0 }] : [404, { error: 'unknown run' }];
    }],
    ['POST', /^\/api\/human\/start$/, () => humanStart()],
    ['POST', /^\/api\/human\/reply$/, (m, body) => humanReply(body)],
    ['POST', /^\/api\/detect$/, (m, body) => detect(body)],
    ['GET', /^\/api\/dashboard$/, () => [200, { business, rules, kpis: kpis(calls), calls: [...calls].reverse(), llm: 'scripted' }]],
    ['POST', /^\/api\/calls\/([^/]+)\/callback-done$/, (m) => {
      const c = calls.find((x) => x.id === decodeURIComponent(m[1]));
      if (!c?.callback) return [404, { error: 'no callback for that call' }];
      c.callback.status = 'done';
      c.humanReached = true;
      c.outcome = c.outcome.replace(/^Message taken/, 'Callback completed');
      return [200, { ok: true }];
    }],
    ['POST', /^\/api\/calls\/([^/]+)\/correct$/, (m, body) => {
      const c = calls.find((x) => x.id === decodeURIComponent(m[1]));
      const type = body?.type;
      if (!c || !['human', 'booking_agent', 'sales_agent'].includes(type)) return [400, { error: 'bad request' }];
      if (c.type !== type) { c.correctedFrom = c.correctedFrom || c.type; c.type = type; }
      if (c.correctedFrom === type) delete c.correctedFrom;
      return [200, { ok: true }];
    }],
    ['POST', /^\/api\/rules$/, (m, body) => {
      for (const k of Object.keys(rules)) if (typeof body?.[k] === 'boolean') rules[k] = body[k];
      return [200, rules];
    }],
    ['POST', /^\/api\/reset$/, () => {
      calls = freshCalls();
      rules = defaultRules();
      humanCalls.clear(); runs.clear(); phoneRuns.clear();
      mcpRun = null;
      for (const k of Object.keys(latest)) delete latest[k];
      return [200, { ok: true }];
    }],
    ['GET', /^\/api\/config$/, () => [200, { llm: 'scripted', agentUrl: null, business, phoneNumber: null, mode }]],
    ['GET', /^\/\.well-known\/agent-card\.json$/, () => [200, agentCard()]],
    ['GET', /^\/api\/qr\.svg$/, () => serverOnly('The payment receipt QR code')],
    ['*', /^\/a2a(\/|$)/, () => serverOnly('The A2A endpoint')],
    // On the live demo line these sit behind secret paths that live/worker.js checks first.
    ['*', /^\/mcp(\/|$)/, () => (live ? notFound() : serverOnly('The MCP connector'))],
    ['*', /^\/vapi\//, () => (live ? notFound() : serverOnly('The phone line'))],
  ];

  // Answer one request: resolves to [status, body].
  async function handle(method, path, body = {}) {
    for (const [m, re, handler] of ROUTES) {
      const match = path.match(re);
      if (match && (m === '*' || m === method)) return handler(match, body);
    }
    return notFound();
  }

  return { handle, connector, phoneMessage };
}
