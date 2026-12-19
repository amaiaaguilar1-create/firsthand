# Firsthand

**Keep the call human.** People reach the owner, AI agents book and pay in seconds, and bots stay out.

Today's AI receptionists put a bot on every caller and turn AI agents away as spam. Firsthand does the opposite for small service businesses:

- **People reach a person.** A caller hears one disclosed greeting and rings straight through to the owner. There's no phone tree and no bot conversation.
- **AI agents get a fast lane.** Agents like Meta's Muse get a quote as data, post a **5¢ refundable hold**, and pay a **$15 deposit** in USDC on **Monad**. It settles in under a second, and the hold comes back.
- **Bots stay out.** Sales and spam bots are asked for the same 5¢ hold. They don't pay, so the owner never hears them. A 5¢ hold only works on-chain, since card fees alone are about 30¢.

The owner sets the rules: which slots stay with people, and what agents may commit to. Agents get speed, not priority.

Built in one day for the HBS × MIT Hackathon (October 24, 2026) by Amaia Aguilar and Ashwini Krishnamurthy. **4th place.**

**Live demo:** https://amaiaaguilar1-create.github.io/firsthand/ · it runs in your browser, with no server. Press `A` (agent), `H` (person) or `S` (bot), or use the buttons under the top bar. Payments are simulated. The phone line and the agent connectors [run in the server version](#what-runs-only-on-the-server) and on the [live demo line](#the-live-demo-line), whose number is available on request.

![The Firsthand stage: an AI agent books Rivera Plumbing in about two seconds and pays a simulated $15 deposit](docs/screenshots/stage-agent.jpg)

## What's in the demo

| Piece | What it shows | Browser demo | Live demo line |
|---|---|---|---|
| **Live stage** (`/`) | One call at a time, readable from the back of a room: who is calling (Person, AI agent, Bot), each step as it happens, and the payment receipt with a QR code to the transaction | Yes, with simulated payments (no QR code) | Yes: real calls and real agents, simulated payments |
| **All calls** (`/#live`) | Mrs. Alvarez's call to the assistant, an agent booking step by step, and a sales bot being blocked | Yes, with scripted replies | Yes, with scripted replies |
| **Owner dashboard** (`/#dashboard`) | People reached, callbacks waiting, agent bookings, bots blocked, owner corrections and rules | Yes | Yes |
| **Demo business page** (`/rivera-plumbing/`) | Rivera Plumbing & Heating, the made-up plumber the demo answers for | Yes | Yes |
| **Phone line** (Vapi) | A real number. People are transferred to the owner's phone, or on a demo line hear a thank-you message; agents get the booking lane; sales bots are ended | No | Yes: people hear the thank-you message and no one's phone rings |
| **Agent connector** (`/mcp`) | An MCP server any agent can use (tested live with Meta Muse): `get_business_info`, `get_quote`, `book_visit` | No | Yes, at a private link |
| **A2A-style endpoints** | `/.well-known/agent-card.json`, plus `/a2a/hello` and `/a2a/book`, with x402-style HTTP 402 payment requests | A copy of the agent card, at `agent-card.json` | The agent card only |

## What runs only on the server

The browser demo on GitHub Pages has no server, so `pages/demo-backend.js` answers the screens' `/api/*` calls from memory, inside the visitor's tab. Each visitor gets their own demo, and a reload starts it fresh. It mirrors `front-desk/server.js`, with three differences:

- **Payments are simulated** and labelled that way. There are no wallets, no Monad transactions, no receipt links and no QR codes. The owner's rules (keep 2:00 PM for people, the 5¢ hold, the $15 deposit) still change what happens.
- **The assistant's replies are scripted**, as on a server with no LLM key.
- **The phone line, the MCP connector and the A2A endpoints** aren't there. The phone line and the connector run on the [live demo line](#the-live-demo-line); all three run in the server version: [run it locally](#run-it-locally) or [deploy it](#deploy-it).

## The live demo line

A real phone number for demos, plus the MCP connector, on Cloudflare's free plan. Someone calls the number while you show the live screen:

- **A person** hears the greeting, then: "Thank you for calling Rivera Plumbing and Heating. As a valued customer, you'd be put straight through to Luis. This is a demo line, so the call ends here. Goodbye." No one's phone rings. The screen sorts the call as **Person**.
- **An AI agent** gets the booking lane: quote, hold, deposit, booked. That's an assistant using the connector (for example Claude, with the connector added under Settings → Connectors), or an AI voice agent calling the number. The screen sorts it as **AI agent**.
- **A sales bot** is told the line doesn't take sales calls, and the call ends.

![The live demo line: a person called, heard the thank-you message, and the call ended without ringing anyone](docs/screenshots/live-person-call.jpg)

It's one Cloudflare Worker (`live/worker.js`) running the same stand-in as the browser demo (`pages/demo-backend.js`) inside one Durable Object, so everyone watching sees the same calls. Payments are simulated and the assistant's replies to the "All calls" lanes are scripted, as in the browser demo. The H, A and S buttons still run rehearsals.

**Set it up** (about 15 minutes, once):

1. Have a Vapi account with its free US number, and put `VAPI_PRIVATE_API_KEY` in `.env`. If `.env` already has `VAPI_ASSISTANT_ID` and `VAPI_PHONE_NUMBER_ID`, they're updated; otherwise a new assistant and number are created.
2. `npm install`, then `npx wrangler login` (it opens Cloudflare in your browser).
3. `npm run live:setup`. It makes the two secrets if `.env` doesn't have them, deploys the Worker, stores the secrets in Cloudflare, and points your Vapi number at the Worker. At the end it prints the live screen's address and the connector link. Keep the connector link private.

Run `npm run live:setup` again after changing anything; it's safe to repeat.

**Costs.** The Worker is free: Cloudflare's free plan allows 100,000 requests a day, and past that it stops answering until midnight UTC rather than billing. An open live screen uses about 4,300 an hour and pauses in a background tab. The Vapi number is free; calls cost about 8–13¢ a minute from prepaid Vapi credit, and each call is capped at 2 minutes. Keep auto-reload off in Vapi, so the most anyone can spend by calling over and over is your balance. Bookings through the connector use no phone minutes.

**Settings** (in `.env`, then run `npm run live:setup` again):

| Setting | Purpose |
|---|---|
| `PHONE_THANK_YOU_MESSAGE` | What people hear instead of the default message |
| `PHONE_MAX_SECONDS` | Longest call, in seconds (default 120) |
| `PHONE_MODEL` | The OpenAI model Vapi uses (default: the first of `gpt-4.1-mini`, `gpt-4o-mini`, `gpt-4o` that Vapi accepts) |

**Good to know.** The screen's state lives in memory, so it starts fresh after a few idle minutes, like the server version after a restart. Calls aren't recorded, the caller's number is never stored or shown, and transcripts aren't sent to the Worker. `npm run live:dev` runs it on your machine (put test values for the two secrets in `live/.dev.vars`).

## Run it locally

```bash
npm install
npm run wallets   # one time: creates two throwaway testnet wallets in .env
npm start         # front desk on :3000, caller agent on :4000
```

Open http://localhost:3000. The caller agent's status page, with wallet balances and test buttons, is at http://localhost:4000.

**Fund the test wallets** (`npm run wallets` prints the addresses):
- MON for gas, to both wallets: https://faucet.monad.xyz
- 20 test USDC, to the CALLER wallet: https://faucet.circle.com (network "Monad Testnet")

Without funds, payments run as clearly labelled simulations, so the demo never gets stuck.

**Demo keys:** `H` person · `A` agent · `S` bot · `R` reset (also returns the test USDC) · `M` mute · `D` dashboard

**Just the browser demo:** `npm run preview:pages` builds `dist/` and serves it at http://localhost:4173/firsthand/, the way GitHub Pages does. It needs no `npm install` and no `.env`.

## Deploy it

**Live demo line (Cloudflare Workers, free):** see [The live demo line](#the-live-demo-line).

**Browser demo (GitHub Pages, free):** `.github/workflows/pages.yml` runs `node pages/build.mjs` and publishes `dist/` on every push to `main`. The build stops if `dist/` contains a phone number (other than a fictional 555-01xx one) or anything that looks like a key. One-time setup: **Settings → Pages → Build and deployment → Source: GitHub Actions**.

**Server version, anywhere** (Render, Railway, Fly): a Node 20+ web service with build `npm install` and start `npm start`. The front desk listens on `PORT`; the caller agent runs alongside it on port 4000, internal only. The live screen keeps call state in memory, so run one always-on instance.

**Replit (optional, paid):** Import from GitHub; the included `.replit` runs `npm start` on port 3000. Add the secrets below and publish as a Reserved VM.

| Secret | Purpose |
|---|---|
| `CALLER_PRIVATE_KEY`, `BUSINESS_PRIVATE_KEY`, `BUSINESS_ADDRESS` | Testnet wallets from `npm run wallets`. Never put real funds here. |
| `VAPI_WEBHOOK_SECRET` | Required for the phone line. `npm run phone` creates it; copy the same value here. Without it the phone webhook stays off |
| `VAPI_PHONE_NUMBER` | Optional: shown publicly on the stage and in `/api/config`, for example `+18575550100`. Leave it unset to keep the number private |
| `PHONE_MODE` | Optional: `transfer` if `npm run phone` was run with `PHONE_MODE=transfer`. Default `demo` (the thank-you message) |
| `SHOW_TRANSCRIPTS` | Optional, default off. `true` shows what phone callers say on the public screen (run `npm run phone` with it too) |
| `MCP_TOKEN` | Optional: require `Authorization: Bearer <token>` on `/mcp` |
| `ANTHROPIC_API_KEY` or `GEMINI_API_KEY` | Optional: an LLM writes the in-browser assistant's replies; otherwise they're scripted |

**After deploying, reconnect the outside services to the new URL:**
- **Phone line:** run `TUNNEL_URL=https://your-new-url npm run phone` locally. It needs `VAPI_PRIVATE_API_KEY` in `.env`, creates `VAPI_WEBHOOK_SECRET` if needed, and updates the existing Vapi assistant and number when `VAPI_ASSISTANT_ID` and `VAPI_PHONE_NUMBER_ID` are set. People hear the demo line's thank-you message unless you set `PHONE_MODE=transfer` and `OWNER_PHONE` (the phone that rings as the owner); set the same `PHONE_MODE` on the server.
- **Muse or another agent:** point its custom connector at `https://your-new-url/mcp` (streamable HTTP, no auth).

## How it fits together

```
front-desk/    stage, dashboard, MCP connector, A2A endpoints, Vapi phone webhook
caller-agent/  agent stand-in + sales bot + Monad wallets (viem), internal on :4000
pages/         browser demo: in-browser stand-in for the server, build and preview scripts
live/          live demo line: Cloudflare Worker, its config and the setup command
docs/          spec, build plan, pitch script and judge Q&A from the hackathon
```

All three versions serve the same screens from `front-desk/public` and share the demo data in `front-desk/data.js`. The browser demo and the live demo line share `pages/demo-backend.js`; the server and the live demo line share the MCP tools in `front-desk/mcp-tools.js`.

Payment steps follow the x402 pattern: an HTTP 402 with a payment request, then a retry with an `X-PAYMENT-TX` header. The front desk verifies each transaction on Monad before confirming. In this demo the caller-agent service signs for both wallets, so it also sends the refund; in production the hold would sit in an escrow contract.

Branding lives in `front-desk/public/brand.js` and `theme.css`.

## Security and privacy

This is a public demo on a test network, built to be safe to leave running:

- **Testnet only.** The wallets hold Monad testnet funds with no real value. Keys live only in `.env` or host secrets; `.env` is git-ignored and nothing secret is committed.
- **Payments are verified, not trusted.** A booking is confirmed only after the front desk finds a successful transfer of at least the requested amount to the business wallet on Monad. Each transaction counts once, and malformed hashes are rejected.
- **The wallet service is internal.** The caller agent listens on `127.0.0.1` only, pays nothing but the business wallet, caps every payment, and talks only to the local front desk.
- **The phone webhook needs a secret.** It's off unless `VAPI_WEBHOOK_SECRET` is set, and requests without it get a 404. On the live demo line, the connector sits behind a second secret, `LIVE_MCP_SECRET`; both are Cloudflare Worker secrets, never in the repo.
- **Callers' privacy.** Calls aren't recorded. On the server, phone numbers are masked to the last four digits, and caller transcripts stay off the public screen unless you turn them on. On the live demo line, the caller's number is never stored or shown, and transcripts aren't sent to it at all.
- **Abuse limits.** Per-IP rate limits on every write, one live booking at a time, size limits on requests, and bounded in-memory state.
- **The browser demo holds nothing secret.** It has no keys, wallets or real phone numbers, and its build checks `dist/` (and the live screen's `dist-live/`) for them before anything is published.

The demo controls (reset, rules, demo calls) are intentionally open, so anyone can try the stage. Don't put real funds or real customer data in it.
