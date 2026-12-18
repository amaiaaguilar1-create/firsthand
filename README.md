# Firsthand

**Keep the call human.** People reach the owner, AI agents book and pay in seconds, and bots stay out.

Today's AI receptionists put a bot on every caller and turn AI agents away as spam. Firsthand does the opposite for small service businesses:

- **People reach a person.** A caller hears one disclosed greeting and rings straight through to the owner. There's no phone tree and no bot conversation.
- **AI agents get a fast lane.** Agents like Meta's Muse get a quote as data, post a **5¢ refundable hold**, and pay a **$15 deposit** in USDC on **Monad**. It settles in under a second, and the hold comes back.
- **Bots stay out.** Sales and spam bots are asked for the same 5¢ hold. They don't pay, so the owner never hears them. A 5¢ hold only works on-chain, since card fees alone are about 30¢.

The owner sets the rules: which slots stay with people, and what agents may commit to. Agents get speed, not priority.

Built in one day for the HBS × MIT Hackathon (October 24, 2026) by Amaia Aguilar and Ashwini Krishnamurthy. **4th place.**

**Live demo:** https://amaiaaguilar1-create.github.io/firsthand/ · it runs in your browser, with no server. Press `A` (agent), `H` (person) or `S` (bot), or use the buttons under the top bar. Payments are simulated. The phone line and the agent connectors [run in the server version](#what-runs-only-on-the-server).

![The Firsthand stage: an AI agent books Rivera Plumbing in about two seconds and pays a simulated $15 deposit](docs/screenshots/stage-agent.jpg)

## What's in the demo

| Piece | What it shows | In the browser demo |
|---|---|---|
| **Live stage** (`/`) | One call at a time, readable from the back of a room: who is calling (Person, AI agent, Bot), each step as it happens, and the payment receipt with a QR code to the transaction | Yes, with simulated payments (no QR code) |
| **All calls** (`/#live`) | Mrs. Alvarez's call to the assistant, an agent booking step by step, and a sales bot being blocked | Yes, with scripted replies |
| **Owner dashboard** (`/#dashboard`) | People reached, callbacks waiting, agent bookings, bots blocked, owner corrections and rules | Yes |
| **Demo business page** (`/rivera-plumbing/`) | Rivera Plumbing & Heating, the made-up plumber the demo answers for | Yes |
| **Phone line** (Vapi) | A real number. People are transferred to the owner's phone; agents get the booking lane; sales bots are ended | Server only |
| **Agent connector** (`/mcp`) | An MCP server any agent can use (tested live with Meta Muse): `get_business_info`, `get_quote`, `book_visit` | Server only |
| **A2A-style endpoints** | `/.well-known/agent-card.json`, plus `/a2a/hello` and `/a2a/book`, with x402-style HTTP 402 payment requests | Server only (a copy of the agent card is at `agent-card.json`) |

## What runs only on the server

The browser demo on GitHub Pages has no server, so `pages/demo-backend.js` answers the screens' `/api/*` calls from memory, inside the visitor's tab. Each visitor gets their own demo, and a reload starts it fresh. It mirrors `front-desk/server.js`, with three differences:

- **Payments are simulated** and labelled that way. There are no wallets, no Monad transactions, no receipt links and no QR codes. The owner's rules (keep 2:00 PM for people, the 5¢ hold, the $15 deposit) still change what happens.
- **The assistant's replies are scripted**, as on a server with no LLM key.
- **The phone line, the MCP connector and the A2A endpoints** aren't there. They need the server version: [run it locally](#run-it-locally) or [deploy it](#deploy-it).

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

**Browser demo (GitHub Pages, free):** `.github/workflows/pages.yml` runs `node pages/build.mjs` and publishes `dist/` on every push to `main`. The build stops if `dist/` contains a phone number (other than a fictional 555-01xx one) or anything that looks like a key. One-time setup: **Settings → Pages → Build and deployment → Source: GitHub Actions**.

**Server version, anywhere** (Render, Railway, Fly): a Node 20+ web service with build `npm install` and start `npm start`. The front desk listens on `PORT`; the caller agent runs alongside it on port 4000, internal only. The live screen keeps call state in memory, so run one always-on instance.

**Replit (optional, paid):** Import from GitHub; the included `.replit` runs `npm start` on port 3000. Add the secrets below and publish as a Reserved VM.

| Secret | Purpose |
|---|---|
| `CALLER_PRIVATE_KEY`, `BUSINESS_PRIVATE_KEY`, `BUSINESS_ADDRESS` | Testnet wallets from `npm run wallets`. Never put real funds here. |
| `VAPI_WEBHOOK_SECRET` | Required for the phone line. `npm run phone` creates it; copy the same value here. Without it the phone webhook stays off |
| `VAPI_PHONE_NUMBER` | Optional: shown publicly on the stage and in `/api/config`, for example `+18575550100`. Leave it unset to keep the number private |
| `SHOW_TRANSCRIPTS` | Optional, default off. `true` shows what phone callers say on the public screen |
| `MCP_TOKEN` | Optional: require `Authorization: Bearer <token>` on `/mcp` |
| `ANTHROPIC_API_KEY` or `GEMINI_API_KEY` | Optional: an LLM writes the in-browser assistant's replies; otherwise they're scripted |

**After deploying, reconnect the outside services to the new URL:**
- **Phone line:** run `TUNNEL_URL=https://your-new-url npm run phone` locally. It needs `VAPI_PRIVATE_API_KEY` and `OWNER_PHONE` in `.env`, creates `VAPI_WEBHOOK_SECRET` if needed, and updates the existing Vapi assistant and number when `VAPI_ASSISTANT_ID` and `VAPI_PHONE_NUMBER_ID` are set.
- **Muse or another agent:** point its custom connector at `https://your-new-url/mcp` (streamable HTTP, no auth).

## How it fits together

```
front-desk/    stage, dashboard, MCP connector, A2A endpoints, Vapi phone webhook
caller-agent/  agent stand-in + sales bot + Monad wallets (viem), internal on :4000
pages/         browser demo: in-browser stand-in for the server, build and preview scripts
docs/          spec, build plan, pitch script and judge Q&A from the hackathon
```

Both versions serve the same screens from `front-desk/public` and share the demo data in `front-desk/data.js`.

Payment steps follow the x402 pattern: an HTTP 402 with a payment request, then a retry with an `X-PAYMENT-TX` header. The front desk verifies each transaction on Monad before confirming. In this demo the caller-agent service signs for both wallets, so it also sends the refund; in production the hold would sit in an escrow contract.

Branding lives in `front-desk/public/brand.js` and `theme.css`.

## Security and privacy

This is a public demo on a test network, built to be safe to leave running:

- **Testnet only.** The wallets hold Monad testnet funds with no real value. Keys live only in `.env` or host secrets; `.env` is git-ignored and nothing secret is committed.
- **Payments are verified, not trusted.** A booking is confirmed only after the front desk finds a successful transfer of at least the requested amount to the business wallet on Monad. Each transaction counts once, and malformed hashes are rejected.
- **The wallet service is internal.** The caller agent listens on `127.0.0.1` only, pays nothing but the business wallet, caps every payment, and talks only to the local front desk.
- **The phone webhook needs a secret.** It's off unless `VAPI_WEBHOOK_SECRET` is set, and requests without it get a 404.
- **Callers' privacy.** Phone numbers are masked to the last four digits, and caller transcripts stay off the public screen unless you turn them on.
- **Abuse limits.** Per-IP rate limits on every write, one live booking at a time, size limits on requests, and bounded in-memory state.
- **The browser demo holds nothing secret.** It has no keys, wallets or real phone numbers, and its build checks `dist/` for them before anything is published.

The demo controls (reset, rules, demo calls) are intentionally open, so anyone can try the stage. Don't put real funds or real customer data in it.
