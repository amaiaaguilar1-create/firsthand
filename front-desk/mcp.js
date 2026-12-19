// MCP connector so consumer agents (e.g. Meta Muse) can quote and book through the front desk.
// Streamable HTTP, stateless: POST /mcp. Optional bearer token via MCP_TOKEN.
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { buildMcpServer } from './mcp-tools.js';

// hooks: { info(), quote({agentName, issue, zip, when}) -> {run, offer}, book({...}) -> {run, booking, receiptUrl, simulated} }
export function mountMcp(app, hooks) {
  app.post('/mcp', async (req, res) => {
    const token = process.env.MCP_TOKEN;
    if (token && req.get('authorization') !== `Bearer ${token}`) return res.status(401).json({ error: 'Missing or invalid bearer token' });
    try {
      const server = buildMcpServer(hooks);
      const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
      res.on('close', () => { transport.close(); server.close(); });
      await server.connect(transport);
      await transport.handleRequest(req, res, req.body);
    } catch (e) {
      console.error('MCP error:', e);
      if (!res.headersSent) res.status(500).json({ jsonrpc: '2.0', error: { code: -32603, message: 'Internal error' }, id: null });
    }
  });
  const notAllowed = (req, res) => res.status(405).set('Allow', 'POST').json({ jsonrpc: '2.0', error: { code: -32000, message: 'Method not allowed.' }, id: null });
  app.get('/mcp', notAllowed);
  app.delete('/mcp', notAllowed);
}
