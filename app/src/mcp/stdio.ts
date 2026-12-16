#!/usr/bin/env node
/**
 * Custom MCP server (stdio) exposing curated, least-privilege Salesforce tools to any MCP
 * client: Claude Code, Claude Desktop, or the Headless Lab backend.
 *
 * Pattern: Claude -> Custom MCP Server -> Salesforce REST / Composite / Actions APIs.
 * There is deliberately NO tool that writes to Salesforce. Write tools create proposals;
 * a human approves them outside the model loop.
 */
import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { CallToolRequestSchema, ListToolsRequestSchema } from '@modelcontextprotocol/sdk/types.js';
import { createContext } from '../tools/context.js';
import { toolSpecs } from '../tools/jsonSchema.js';
import { runTool } from '../tools/registry.js';
import { UNTRUSTED_CONTENT_POLICY } from '../security/untrusted.js';

const ctx = createContext({ channel: process.env.HAL_CHANNEL ?? 'mcp-stdio' });
const metricsFile = process.env.HAL_METRICS_FILE;

const server = new Server(
  { name: 'salesforce-headless-lab', version: '0.1.0' },
  {
    capabilities: { tools: {} },
    instructions:
      'Salesforce tools that run as a least-privilege integration user. Reads respect sharing and field-level security. ' +
      'No tool writes to Salesforce: propose_* tools create proposals that a human must approve. ' +
      UNTRUSTED_CONTENT_POLICY,
  },
);

server.setRequestHandler(ListToolsRequestSchema, async () => ({
  tools: toolSpecs().map((t) => ({ name: t.name, description: t.description, inputSchema: t.inputSchema as { type: 'object' } })),
}));

server.setRequestHandler(CallToolRequestSchema, async (req) => {
  const before = ctx.client.calls.length;
  const started = Date.now();
  const { ok, result } = await runTool(ctx, req.params.name, req.params.arguments ?? {});
  if (metricsFile) {
    const { appendFileSync } = await import('node:fs');
    appendFileSync(
      metricsFile,
      JSON.stringify({ at: new Date().toISOString(), tool: req.params.name, ok, ms: Date.now() - started, apiCalls: ctx.client.calls.slice(before) }) + '\n',
    );
  }
  return { content: [{ type: 'text', text: JSON.stringify(result) }], isError: !ok };
});

await server.connect(new StdioServerTransport());
