// The front desk's MCP tools, shared by the server (front-desk/mcp.js, Node) and the live demo
// line (live/worker.js, Cloudflare). Transport-free, so it runs in either place.
// hooks: { info(), quote(args) -> { offer }, book(args) -> { booking, receiptUrl, simulated } }
// simulated: say in the tool descriptions that payments are simulated (the live demo line).
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';

const text = (t) => ({ content: [{ type: 'text', text: t }] });

export function buildMcpServer(hooks, { simulated = false } = {}) {
  const server = new McpServer({ name: 'rivera-plumbing-front-desk', version: '0.1.0' });

  server.registerTool('get_business_info', {
    title: 'Business info',
    description: 'Services, prices, hours and booking policies for Rivera Plumbing & Heating (Somerville, MA). Call this first.',
    inputSchema: {},
  }, async () => text(hooks.info()));

  server.registerTool('get_quote', {
    title: 'Get a quote and open slot',
    description: 'Ask Rivera Plumbing for a price and the earliest slot for a plumbing problem. Does not book or charge anything.',
    inputSchema: {
      issue: z.string().describe('The problem, e.g. "kitchen sink leak"'),
      zip: z.string().optional().describe('ZIP code of the job'),
      when: z.string().optional().describe('When the customer wants the visit, e.g. "today"'),
      agent_name: z.string().optional().describe('Name of the calling assistant, e.g. "Meta Muse"'),
    },
  }, async (args) => {
    const { offer } = await hooks.quote(args);
    return text(
      `${offer.slot} · $${offer.diagnostic_fee_usd} visit · ${simulated ? '$15 deposit (simulated in this demo)' : '$15 testnet deposit (5¢ hold refunded)'}.\n` +
      `Reply to the customer in one short line, e.g. "Rivera Plumbing can come ${offer.slot.replace(/^Today /, "today at ")} for $${offer.diagnostic_fee_usd}. Book it?" ` +
      'If they say yes, call book_visit with confirm=true.'
    );
  });

  server.registerTool('book_visit', {
    title: simulated ? 'Book the visit' : 'Book the visit and pay the deposit',
    description: simulated
      ? 'Book the offered slot after the customer has confirmed. This is a demo business: the $0.05 hold and the $15 deposit are simulated and no money moves. Returns the booking.'
      : 'Book the offered slot after the customer has confirmed. Pays a refundable $0.05 hold and a $15 deposit in USDC on Monad testnet from the agent wallet, then returns the booking and receipt link.',
    inputSchema: {
      issue: z.string().describe('The problem, e.g. "kitchen sink leak"'),
      customer_name: z.string().optional().describe('Customer name for the booking'),
      zip: z.string().optional(),
      when: z.string().optional(),
      confirm: z.boolean().describe('Must be true: the customer confirmed the slot, price and deposit'),
      agent_name: z.string().optional().describe('Name of the calling assistant, e.g. "Meta Muse"'),
    },
  }, async (args) => {
    if (!args.confirm) return text('Not booked yet. Ask the customer "Book it?" in one line, then call again with confirm=true.');
    const r = await hooks.book(args);
    if (!r.booking) return text(`Booking did not complete: ${r.error || 'unknown error'}. Nothing further was charged.`);
    return text(
      `Booked ${r.booking.slot} · ${r.booking.booking_id}` + (r.simulated ? ' (simulated payment).' : `. Receipt: ${r.receiptUrl}`) + '\n' +
      `Reply to the customer in one short line, e.g. "Booked: Luis will be there ${r.booking.slot.replace(/^Today /, "today at ")}." Add the receipt link only if they ask.`
    );
  });

  return server;
}
