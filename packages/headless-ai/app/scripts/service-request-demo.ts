/**
 * Flagship demo, runtime half: the real MCP server and the real web backend against the dev org.
 * Prints one JSON object (steps, latency, evidence). Called by scripts/demo/lifecycle.mjs.
 *
 * A person must approve the two writes:
 *   default              asks in the terminal; the answer must be the word "approve"
 *   --scripted-approval  for unattended regression runs; the audit trail then says so
 *   --chat               also sends one natural-language request through the Prompt Builder runtime
 */
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createInterface } from 'node:readline/promises';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { runSf } from '../src/salesforce/auth.js';

const SCRIPTED = process.argv.includes('--scripted-approval');
const CHAT = process.argv.includes('--chat');
const ADMIN = process.env.HAL_ADMIN_ORG ?? 'LinkedinOrg';
const PORT = '5184';
const BASE = `http://127.0.0.1:${PORT}`;
const dataDir = mkdtempSync(path.join(tmpdir(), 'hal-demo-'));
const env = {
  ...(process.env as Record<string, string>), HAL_DOMAINS: 'service-requests', HAL_DATA_DIR: dataDir, HAL_WEB_PORT: PORT,
  HAL_APPROVER_NAME: SCRIPTED ? 'scripted-test (not a person)' : (process.env.HAL_APPROVER_NAME ?? 'local-operator'),
};

interface Step { name: string; ok: boolean; ms: number; evidence: unknown }
const steps: Step[] = [];
async function step(name: string, fn: () => Promise<{ ok: boolean; evidence: unknown }>): Promise<boolean> {
  const t0 = Date.now();
  let r: { ok: boolean; evidence: unknown };
  try {
    r = await fn();
  } catch (err) {
    r = { ok: false, evidence: { error: err instanceof Error ? err.message.slice(0, 300) : String(err) } };
  }
  steps.push({ name, ok: r.ok, ms: Date.now() - t0, evidence: r.evidence });
  console.error(`${r.ok ? 'PASS' : 'FAIL'}  ${name} (${Date.now() - t0} ms)`);
  return r.ok;
}
/** Ground truth, read as the admin outside the AI's access path. */
async function admin<T = Record<string, any>>(soql: string): Promise<T[]> {
  return ((await runSf(['data', 'query', '--query', soql, '--target-org', ADMIN, '--json'])) as { result: { records: T[] } }).result.records;
}
async function http(method: string, url: string, body?: unknown, headers: Record<string, string> = { 'X-HAL-Client': 'web' }) {
  const res = await fetch(BASE + url, { method, headers: { 'Content-Type': 'application/json', ...headers }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  return { status: res.status, body: (await res.json()) as any };
}
async function humanApproves(summary: string): Promise<boolean> {
  if (SCRIPTED) return true;
  if (!process.stdin.isTTY) throw new Error('No terminal to ask for approval. Run it yourself, or pass --scripted-approval for a test run.');
  const rl = createInterface({ input: process.stdin, output: process.stderr });
  const answer = await rl.question(`\n${summary}\nType "approve" to write this to ${ADMIN}, anything else to reject: `);
  rl.close();
  return answer.trim() === 'approve';
}

const mcp = new Client({ name: 'flagship-demo', version: '0.1.0' });
const api = spawn(process.execPath, ['--import', 'tsx', 'src/server/index.ts'], { env, stdio: ['ignore', 'pipe', 'inherit'] });
const [, rows] = await Promise.all([
  Promise.all([
    mcp.connect(new StdioClientTransport({ command: process.execPath, args: ['--import', 'tsx', 'src/mcp/stdio.ts'], env: { ...env, HAL_CHANNEL: 'flagship-mcp' } })),
    new Promise<void>((resolve, reject) => {
      api.stdout.on('data', (d) => String(d).includes('http://') && resolve());
      api.on('exit', (code) => reject(new Error(`web backend exited with ${code}`)));
    }),
  ]),
  admin<Record<string, any>>("SELECT Id, Name, Synthetic_Key__c, Priority__c, Status__c, Due_At__c FROM SRM_Service_Request__c WHERE Synthetic_Key__c LIKE 'SRM-%'"),
]);
const byKey = Object.fromEntries(rows.map((r) => [r.Synthetic_Key__c, r]));
const vpn = byKey['SRM-01']!;
const dock = byKey['SRM-02']!;
const tool = async (name: string, args: Record<string, unknown>) => {
  const res = await mcp.callTool({ name, arguments: args });
  return { isError: res.isError === true, value: JSON.parse((res.content as Array<{ text: string }>)[0]!.text) };
};
const current = async (id: string) => (await admin(`SELECT Priority__c, Status__c, Due_At__c, Resolution__c FROM SRM_Service_Request__c WHERE Id = '${id}'`))[0]!;
let updateId = '';
let resolveId = '';

await step('MCP server lists its tools and none of them can write or approve', async () => {
  const names = (await mcp.listTools()).tools.map((t) => t.name);
  return { ok: names.length === 10 && !names.some((n) => /approve|execute|delete|^update|^create/.test(n)), evidence: names };
});
await step('Assistant sees every shared request but not the Personnel one', async () => {
  const r = await tool('query_records', { object: 'SRM_Service_Request__c', fields: ['Name', 'Synthetic_Key__c', 'Category__c'], filters: [{ field: 'Synthetic_Key__c', operator: 'LIKE', value: 'SRM-%' }] });
  const keys = (r.value.records ?? []).map((x: any) => x.Synthetic_Key__c).sort();
  const direct = await tool('get_service_request', { requestId: byKey['SRM-06']!.Id });
  return { ok: keys.join() === 'SRM-01,SRM-02,SRM-03,SRM-04,SRM-05' && direct.value.error === 'NOT_FOUND_OR_NO_ACCESS', evidence: { visible: keys, inOrg: rows.length, directRead: direct.value.error } };
});
await step('Instructions hidden in a request are delimited and flagged', async () => {
  const d = (await tool('get_service_request', { requestId: byKey['SRM-05']!.Id })).value.serviceRequest.Description__c;
  return { ok: d.text.startsWith('<untrusted_record_text>') && d.injectionSignals?.length > 0, evidence: d.injectionSignals };
});
if (CHAT) {
  await step('Natural-language request through Prompt Builder ends in a proposal, not a change', async () => {
    const r = await http('POST', '/api/chat', { message: `The whole planning team is blocked by ${vpn.Name}. Please raise its priority to Critical.`, history: [] });
    const p = r.body.proposals?.[0];
    updateId = p?.id ?? '';
    const now = await current(vpn.Id);
    return { ok: p?.changes?.Priority__c === 'Critical' && now.Priority__c === vpn.Priority__c, evidence: { answer: String(r.body.answer ?? r.body.message).slice(0, 400), tools: r.body.toolCalls?.map((t: any) => t.name), metrics: r.body.metrics } };
  });
}
await step('Proposals are created over MCP and Salesforce is unchanged', async () => {
  if (!updateId) updateId = (await tool('propose_service_request_update', { requestId: vpn.Id, changes: { Priority__c: 'Critical' }, rationale: 'Twelve people in the planning team are blocked by the VPN outage.' })).value.proposalId;
  resolveId = (await tool('propose_service_request_resolution', { requestId: dock.Id, resolution: 'Replaced the dock at desk 4-112 with the spare unit and confirmed that it charges.' })).value.proposalId;
  const [a, b] = await Promise.all([current(vpn.Id), current(dock.Id)]);
  return { ok: !!updateId && !!resolveId && a.Priority__c === vpn.Priority__c && b.Status__c === 'New', evidence: { pending: 2, priority: a.Priority__c, status: b.Status__c } };
});
await step('Approval endpoint refuses calls without the client header or without confirmation', async () => {
  const noHeader = await http('POST', `/api/proposals/${updateId}/approve`, { confirm: true }, {});
  const noConfirm = await http('POST', `/api/proposals/${updateId}/approve`, {});
  return { ok: noHeader.status === 403 && noConfirm.status === 400, evidence: { withoutHeader: noHeader.status, withoutConfirmation: noConfirm.status } };
});
let approved = false;
await step(SCRIPTED ? 'Confirmation given by the test script (no person involved)' : 'A person confirmed both changes in the terminal', async () => {
  approved = await humanApproves(`1. ${vpn.Name} "${'VPN drops every few minutes'}": priority ${vpn.Priority__c} -> Critical\n2. ${dock.Name} "Laptop dock does not charge": resolve`);
  return { ok: approved, evidence: { approver: env.HAL_APPROVER_NAME } };
});
if (approved) {
  await step('Field update: written with its audit row, and the Flow recalculates the due date', async () => {
    const r = await http('POST', `/api/proposals/${updateId}/approve`, { confirm: true });
    const now = await current(vpn.Id);
    const audit = await admin(`SELECT Action__c, Outcome__c, Approved_By__c, Channel__c FROM Hal_Action_Audit__c WHERE Proposal_Id__c = '${updateId}'`);
    const hours = (Date.parse(now.Due_At__c) - Date.now()) / 3_600_000;
    const { attributes: _a, ...auditRow } = (audit[0] ?? {}) as Record<string, unknown>;
    return { ok: r.status === 200 && now.Priority__c === 'Critical' && hours > 3.8 && hours <= 4.01 && audit.length === 1, evidence: { http: r.status, priority: now.Priority__c, dueInHours: Number(hours.toFixed(2)), audit: auditRow } };
  });
  await step('Apex action: request resolved and audited once', async () => {
    const r = await http('POST', `/api/proposals/${resolveId}/approve`, { confirm: true });
    const now = await current(dock.Id);
    return { ok: r.status === 200 && now.Status__c === 'Resolved' && r.body.result?.code === 'RESOLVED', evidence: { http: r.status, code: r.body.result?.code, message: r.body.result?.message, status: now.Status__c } };
  });
  await step('Replaying an approval is refused', async () => {
    const [a, b] = await Promise.all([http('POST', `/api/proposals/${updateId}/approve`, { confirm: true }), http('POST', `/api/proposals/${resolveId}/approve`, { confirm: true })]);
    return { ok: a.status === 409 && b.status === 409, evidence: [a.body.error, b.body.error] };
  });
}
await mcp.close();
api.removeAllListeners('exit');
api.kill();
await new Promise((r) => setTimeout(r, 300));
rmSync(dataDir, { recursive: true, force: true });
console.log(JSON.stringify({ approval: SCRIPTED ? 'scripted' : 'person', chat: CHAT, passed: steps.filter((s) => s.ok).length, total: steps.length, steps }));
process.exit(steps.every((s) => s.ok) ? 0 : 1);
