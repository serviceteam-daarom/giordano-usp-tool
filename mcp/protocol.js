// MCP over Streamable HTTP, stateless: every POST gets one JSON answer.
// Knows nothing about Tray Studio; tools and the caller come in as arguments.
import { problem } from './schema.js';

const VERSIONS = ['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05'];
const RANK = { viewer: 1, editor: 2, admin: 3 };

/** Problem the AI can act on. The message is shown to the AI and the user. */
export class ToolError extends Error {}

export const allowedTools = (tools, role) => tools.filter((t) => RANK[role] >= RANK[t.role]);

const describe = (t) => ({
  name: t.name,
  title: t.title,
  description: t.description,
  inputSchema: t.input,
  annotations: {
    title: t.title,
    readOnlyHint: t.kind === 'read',
    destructiveHint: t.kind === 'delete',
    idempotentHint: t.kind === 'read',
    openWorldHint: !!t.web,
  },
});

function friendly(err) {
  if (err instanceof ToolError) return err.message;
  const msg = String(err?.message ?? '');
  if (/row-level security|permission denied/i.test(msg)) return 'This account does not have permission for this action.';
  if (err?.code === '42501') return msg.slice(0, 200);
  if (err?.code === '23514' || err?.code === '22001') return 'The database refused a value: too long or not in the right format. ' + msg.slice(0, 160);
  if (err?.code === '23505') return 'This already exists.';
  if (err?.code === 'P0001' || err?.code === '22023') return msg.slice(0, 200);
  return '';
}

async function callTool(tools, ctx, params) {
  const tool = allowedTools(tools, ctx.role).find((t) => t.name === params?.name);
  const fail = (text) => ({ content: [{ type: 'text', text }], isError: true });
  if (!tool) {
    const exists = tools.some((t) => t.name === params?.name);
    return fail(exists ? `Your role (${ctx.role}) cannot use ${params.name}. An admin can change your role in Settings.` : `Unknown tool: ${String(params?.name).slice(0, 60)}`);
  }
  const args = params.arguments ?? {};
  const wrong = problem(tool.input, args);
  if (wrong) return fail(wrong);
  try {
    const result = await tool.run(args, ctx);
    return { content: [{ type: 'text', text: typeof result === 'string' ? result : JSON.stringify(result, null, 1) }] };
  } catch (err) {
    const known = friendly(err);
    if (!known) console.error('tool failed', tool.name, err?.code ?? '', String(err?.message ?? err).slice(0, 300));
    return fail(known || 'Something went wrong in Tray Studio. Try again.');
  }
}

/** Answers one JSON-RPC message. Returns null for notifications. */
export async function answer(message, { tools, ctx, server, instructions }) {
  const id = message?.id;
  const ok = (result) => ({ jsonrpc: '2.0', id, result });
  const error = (code, text) => ({ jsonrpc: '2.0', id: id ?? null, error: { code, message: text } });
  if (message?.jsonrpc !== '2.0' || typeof message.method !== 'string') {
    // Answers from the client (no method) need no reply.
    return message?.jsonrpc === '2.0' && ('result' in message || 'error' in message) ? null : error(-32600, 'Invalid request');
  }
  if (id === undefined) return null;
  switch (message.method) {
    case 'initialize': {
      const asked = message.params?.protocolVersion;
      return ok({ protocolVersion: VERSIONS.includes(asked) ? asked : VERSIONS[0], capabilities: { tools: { listChanged: false } }, serverInfo: server, instructions });
    }
    case 'ping':
      return ok({});
    case 'tools/list':
      return ok({ tools: allowedTools(tools, ctx.role).map(describe) });
    case 'tools/call':
      return ok(await callTool(tools, ctx, message.params));
    default:
      return error(-32601, 'Method not found');
  }
}
