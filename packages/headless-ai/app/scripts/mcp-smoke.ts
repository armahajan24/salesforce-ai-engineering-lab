/**
 * Smoke test: start the MCP stdio server as a child process, list tools, and call a few
 * read tools against the org authorized as HAL_SF_ORG (default HalIntegration).
 * Usage: npx tsx scripts/mcp-smoke.ts
 */
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';

const transport = new StdioClientTransport({
  command: process.execPath,
  args: ['--import', 'tsx', 'src/mcp/stdio.ts'],
  env: { ...(process.env as Record<string, string>), HAL_CHANNEL: 'mcp-smoke' },
});
const client = new Client({ name: 'hal-smoke', version: '0.0.1' });
await client.connect(transport);

const { tools } = await client.listTools();
console.log('tools:', tools.map((t) => t.name).join(', '));

async function call(name: string, args: Record<string, unknown>) {
  const t0 = Date.now();
  const res = await client.callTool({ name, arguments: args });
  const text = (res.content as Array<{ text: string }>)[0]?.text ?? '';
  console.log(`\n== ${name} (${Date.now() - t0} ms) isError=${String(res.isError ?? false)}\n${text.slice(0, 700)}`);
}

await call('describe_object', { object: 'Case' });
await call('query_records', { object: 'Account', fields: ['Name', 'Industry'], limit: 3 });
await call('query_records', { object: 'Case', fields: ['CaseNumber', 'Hal_Internal_Notes__c'], limit: 3 });
await call('query_records', { object: 'Case', fields: ['CaseNumber'], filters: [{ field: 'Priority', operator: '=', value: 'Urgent' }] });
await call('get_case_context', { caseId: '500000000000000AAA' });
await client.close();
