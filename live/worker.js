// The live demo line: a Cloudflare Worker (free plan) that answers the Vapi phone line, the MCP
// connector and the live screen. Static files are served by Workers static assets; every API
// request goes to one Durable Object, so everyone watching sees the same calls.
//
// Secrets (set by `npm run live:setup`, never in the repo):
//   VAPI_WEBHOOK_SECRET  the phone line posts to /vapi/webhook/<secret>
//   LIVE_MCP_SECRET      AI agents connect to /mcp/<secret>
// Without a secret, its path answers 404.
//
// The screen's state lives in memory: it starts fresh when the object has been idle for a few
// minutes, like the server version after a restart. Payments are always simulated.
import { DurableObject } from 'cloudflare:workers';
import { WebStandardStreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js';
import { createBackend } from '../pages/demo-backend.js';
import { buildMcpServer } from '../front-desk/mcp-tools.js';

const SECURITY_HEADERS = { 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer', 'Cache-Control': 'no-store' };
const json = (status, body, headers = {}) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', ...SECURITY_HEADERS, ...headers } });
const API_PATH = /^\/(api|mcp|vapi|a2a)(\/|$)|^\/\.well-known\//;
const MAX_BODY = { api: 20_000, vapi: 256_000, mcp: 64_000 };

const encoder = new TextEncoder();
function sameSecret(given, expected) {
  if (!expected || !given) return false;
  const a = encoder.encode(given), b = encoder.encode(expected);
  return a.byteLength === b.byteLength && crypto.subtle.timingSafeEqual(a, b);
}

async function readJson(request, limit) {
  const text = await request.text();
  if (text.length > limit) return { error: json(413, { error: 'Request too large' }) };
  if (!text) return { body: {} };
  try { return { body: JSON.parse(text) }; } catch { return { error: json(400, { error: 'Body must be JSON' }) }; }
}

export class FrontDesk extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.backend = createBackend({ mode: 'live' });
  }

  async fetch(request) {
    const { pathname } = new URL(request.url);
    const method = request.method.toUpperCase();

    // The phone line (Vapi server messages). The Worker has already checked the secret.
    if (pathname === '/vapi/webhook') {
      if (method !== 'POST') return json(405, { error: 'Method not allowed' }, { Allow: 'POST' });
      const { body, error } = await readJson(request, MAX_BODY.vapi);
      if (error) return error;
      return json(200, await this.backend.phoneMessage(body?.message || {}));
    }

    // The MCP connector, stateless, JSON responses. The Worker has already checked the secret.
    if (pathname === '/mcp') {
      if (method !== 'POST') return json(405, { jsonrpc: '2.0', error: { code: -32000, message: 'Method not allowed.' }, id: null }, { Allow: 'POST' });
      const server = buildMcpServer(this.connectorHooks(), { simulated: true });
      const transport = new WebStandardStreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true, maxRequestBodySize: MAX_BODY.mcp });
      await server.connect(transport);
      try {
        return await transport.handleRequest(request);
      } finally {
        transport.close(); server.close();
      }
    }

    // Everything the screen asks for.
    let body = {};
    if (method !== 'GET' && method !== 'HEAD') {
      const read = await readJson(request, MAX_BODY.api);
      if (read.error) return read.error;
      body = read.body;
    }
    const [status, out] = await this.backend.handle(method, pathname, body);
    return json(status, out);
  }

  connectorHooks() {
    const { connector } = this.backend;
    return {
      info: () => connector.info(),
      quote: (args) => connector.quote(args),
      book: (args) => connector.book(args),
    };
  }
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (!API_PATH.test(url.pathname)) return env.ASSETS.fetch(request);

    // Secret paths: only the saved Vapi assistant and the people Amaia shares the connector
    // link with know them. Anything else gets the same 404 as an unknown path.
    let forward = url.pathname;
    const vapi = url.pathname.match(/^\/vapi\/webhook\/([^/]+)$/);
    const mcp = url.pathname.match(/^\/mcp\/([^/]+)$/);
    if (vapi) {
      if (!sameSecret(vapi[1], env.VAPI_WEBHOOK_SECRET)) return json(404, { error: 'Not found' });
      forward = '/vapi/webhook';
    } else if (mcp) {
      if (!sameSecret(mcp[1], env.LIVE_MCP_SECRET)) return json(404, { error: 'Not found' });
      forward = '/mcp';
    } else if (/^\/(mcp|vapi)(\/|$)/.test(url.pathname)) {
      return json(404, { error: 'Not found' });
    }

    const target = new URL(url);
    target.pathname = forward;
    const stub = env.FRONT_DESK.get(env.FRONT_DESK.idFromName('live'));
    return stub.fetch(new Request(target, request));
  },
};
