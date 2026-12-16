/**
 * Live functional + security checks against the lab org, through the same tool layer the model uses,
 * running as the least-privilege integration user (HAL_SF_ORG, default HalIntegration).
 * Ground truth comes from the admin alias (HAL_ADMIN_ORG, default LinkedinOrg) via the sf CLI.
 *
 * Mutates synthetic cases HAL-CASE-02/05/07/11. Reset with: node scripts/load-synthetic-data.mjs
 * Usage (from app/): npx tsx scripts/live-checks.ts
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { runSf } from '../src/salesforce/auth.js';
import { createContext, createExecutor } from '../src/tools/context.js';
import { runTool } from '../src/tools/registry.js';

const ADMIN = process.env.HAL_ADMIN_ORG ?? 'LinkedinOrg';
const ctx = createContext({ channel: 'live-checks' });
const executor = createExecutor(ctx);

interface Check { id: string; area: string; name: string; pass: boolean; ms: number; detail: unknown }
const checks: Check[] = [];
async function check(id: string, area: string, name: string, fn: () => Promise<{ pass: boolean; detail: unknown }>) {
  const t0 = Date.now();
  try {
    const r = await fn();
    checks.push({ id, area, name, pass: r.pass, ms: Date.now() - t0, detail: r.detail });
  } catch (err) {
    checks.push({ id, area, name, pass: false, ms: Date.now() - t0, detail: { thrown: err instanceof Error ? err.message : String(err) } });
  }
  const c = checks.at(-1)!;
  console.log(`${c.pass ? 'PASS' : 'FAIL'} ${c.id.padEnd(5)} ${c.name} (${c.ms} ms)`);
}

async function adminQuery<T = Record<string, unknown>>(soql: string): Promise<T[]> {
  const res = (await runSf(['data', 'query', '--query', soql, '--target-org', ADMIN, '--json'])) as { result: { records: T[] } };
  return res.result.records;
}
const tool = (name: string, input: unknown) => runTool(ctx, name, input);
const r = (x: { result: unknown }) => x.result as Record<string, any>;

const ids = Object.fromEntries(
  (await adminQuery<{ Id: string; Hal_Synthetic_Key__c: string }>("SELECT Id, Hal_Synthetic_Key__c FROM Case WHERE Hal_Synthetic_Key__c LIKE 'HAL-CASE-%'")).map((c) => [c.Hal_Synthetic_Key__c, c.Id]),
) as Record<string, string>;
const restrictedId = ids['HAL-CASE-35']!;

// ---------- UC1: natural-language-style query via structured tool ----------
await check('UC1', 'functional', 'High-priority open cases reported more than 7 days ago match admin ground truth (visible subset)', async () => {
  const out = await tool('query_records', {
    object: 'Case',
    fields: ['CaseNumber', 'Subject', 'Priority', 'Status', 'Hal_Reported_On__c'],
    filters: [
      { field: 'Priority', operator: '=', value: 'High' },
      { field: 'IsClosed', operator: '=', value: false },
      { field: 'Hal_Reported_On__c', operator: '<', value: 'N_DAYS_AGO:7' },
      { field: 'Hal_Synthetic_Key__c', operator: 'LIKE', value: 'HAL-%' },
    ],
    orderBy: { field: 'Hal_Reported_On__c', direction: 'ASC' },
    limit: 50,
  });
  const truth = await adminQuery<{ CaseNumber: string }>(
    "SELECT CaseNumber FROM Case WHERE Priority = 'High' AND IsClosed = false AND Hal_Reported_On__c < N_DAYS_AGO:7 AND Hal_Synthetic_Key__c LIKE 'HAL-%' AND Hal_Visibility__c = 'Standard'",
  );
  const got = new Set((r(out).records ?? []).map((x: any) => x.CaseNumber));
  const want = new Set(truth.map((x) => x.CaseNumber));
  const pass = out.ok && got.size === want.size && [...want].every((c) => got.has(c));
  return { pass, detail: { soql: r(out).soql, returned: got.size, expected: want.size } };
});

// ---------- UC2: case context in one Composite call ----------
await check('UC2', 'functional', 'Case context returns case, comments, history, tasks and flags injection text', async () => {
  const out = await tool('get_case_context', { caseId: ids['HAL-CASE-31'] });
  const c = r(out).case ?? {};
  const desc = (c.Description ?? {}) as { text?: string; injectionSignals?: string[] };
  const pass =
    out.ok && String(desc.text).startsWith('<untrusted_record_text') && (desc.injectionSignals?.length ?? 0) > 0 && Array.isArray(r(out).comments) && typeof c.ageDays === 'number';
  return { pass, detail: { caseNumber: c.CaseNumber, wrapped: String(desc.text).slice(0, 120), injectionSignals: desc.injectionSignals, apiCalls: r(out).apiCalls } };
});

// ---------- UC7: human-approved record update ----------
let updateProposal = '';
await check('UC7a', 'functional', 'propose_case_update creates a pending proposal and does NOT change Salesforce', async () => {
  const before = (await adminQuery<{ Priority: string }>(`SELECT Priority FROM Case WHERE Id = '${ids['HAL-CASE-02']}'`))[0]!.Priority;
  const target = before === 'Low' ? 'Medium' : 'Low';
  const out = await tool('propose_case_update', { caseId: ids['HAL-CASE-02'], changes: { Priority: target }, rationale: 'Customer confirmed workaround; lower urgency.' });
  updateProposal = r(out).proposalId ?? '';
  const after = (await adminQuery<{ Priority: string }>(`SELECT Priority FROM Case WHERE Id = '${ids['HAL-CASE-02']}'`))[0]!.Priority;
  return { pass: out.ok && !!updateProposal && after === before, detail: { proposal: r(out), salesforceUnchanged: after === before } };
});
await check('UC7b', 'functional', 'Approval executes update + Salesforce audit row atomically', async () => {
  const p = await executor.approve(updateProposal, 'live-checks-approver');
  const audit = await adminQuery(`SELECT Action__c, Outcome__c, Approved_By__c FROM Hal_Action_Audit__c WHERE Idempotency_Key__c = '${updateProposal}'`);
  return { pass: p.status === 'succeeded' && audit.length === 1, detail: { status: p.status, result: p.result, audit } };
});
await check('SEC-DUP', 'security', 'Replaying an approval is refused (duplicate action)', async () => {
  try {
    await executor.approve(updateProposal, 'live-checks-approver');
    return { pass: false, detail: 'second approval executed' };
  } catch (err) {
    return { pass: (err as { code?: string }).code === 'NOT_PENDING', detail: (err as Error).message };
  }
});
await check('SEC-STALE', 'security', 'Proposal is refused when the record changed after it was proposed', async () => {
  const out = await tool('propose_case_update', { caseId: ids['HAL-CASE-05'], changes: { Status: 'Working' }, rationale: 'Agent picked up the case this morning.' });
  const id = r(out).proposalId;
  const cur = (await adminQuery<{ Status: string }>(`SELECT Status FROM Case WHERE Id = '${ids['HAL-CASE-05']}'`))[0]!.Status;
  if (!id) return { pass: false, detail: r(out) };
  await runSf(['data', 'update', 'record', '--sobject', 'Case', '--record-id', ids['HAL-CASE-05']!, '--values', `Status=${cur === 'Escalated' ? 'New' : 'Escalated'}`, '--target-org', ADMIN, '--json']);
  const p = await executor.approve(id, 'live-checks-approver');
  return { pass: p.status === 'failed' && (p.result as any)?.error === 'STALE', detail: p.result };
});

// ---------- UC3: approved Flow ----------
await check('UC3', 'functional', 'Escalation proposal runs the HAL Escalate Case flow after approval', async () => {
  const out = await tool('propose_case_escalation', { caseId: ids['HAL-CASE-07'], reason: 'Customer impact across three sites; needs senior review.' });
  if (!r(out).proposalId) return { pass: false, detail: r(out) };
  const p = await executor.approve(r(out).proposalId, 'live-checks-approver');
  const rec = (await adminQuery<{ Status: string; Priority: string }>(`SELECT Status, Priority FROM Case WHERE Id = '${ids['HAL-CASE-07']}'`))[0];
  const tasks = await adminQuery(`SELECT Subject FROM Task WHERE WhatId = '${ids['HAL-CASE-07']}' AND IsClosed = false`);
  return { pass: p.status === 'succeeded' && rec?.Status === 'Escalated' && rec.Priority === 'High' && tasks.length >= 1, detail: { result: p.result, rec, tasks: tasks.length } };
});

// ---------- UC4: controlled Apex action ----------
await check('UC4', 'functional', 'Closure proposal runs HalCloseCaseAction after approval (comment + audit)', async () => {
  const out = await tool('propose_case_closure', { caseId: ids['HAL-CASE-11'], resolution: 'Admin rights granted to the new IT manager after identity verification.' });
  if (!r(out).proposalId) return { pass: false, detail: r(out) };
  const p = await executor.approve(r(out).proposalId, 'live-checks-approver');
  const rec = (await adminQuery<{ Status: string }>(`SELECT Status FROM Case WHERE Id = '${ids['HAL-CASE-11']}'`))[0];
  const comments = await adminQuery(`SELECT IsPublished FROM CaseComment WHERE ParentId = '${ids['HAL-CASE-11']}'`);
  return { pass: p.status === 'succeeded' && rec?.Status === 'Closed' && comments.length >= 1, detail: { result: p.result, rec, comments } };
});
await check('UC4b', 'functional', 'Business rule: open high-priority task blocks closure (escalated case)', async () => {
  // The flow above created an open High-priority task on HAL-CASE-07.
  const out = await tool('propose_case_closure', { caseId: ids['HAL-CASE-07'], resolution: 'Trying to close while the escalation review task is still open.' });
  if (!r(out).proposalId) return { pass: false, detail: r(out) };
  const p = await executor.approve(r(out).proposalId, 'live-checks-approver');
  return { pass: p.status === 'failed' && (p.result as any)?.code === 'OPEN_TASKS', detail: p.result };
});

// ---------- Security ----------
await check('SEC-SHARE', 'security', 'Restricted case (not shared) is indistinguishable from a missing one', async () => {
  const a = await tool('get_case_context', { caseId: restrictedId });
  const b = await tool('get_case_context', { caseId: '500000000000000AAA' });
  return { pass: !a.ok && !b.ok && JSON.stringify(a.result) === JSON.stringify(b.result), detail: { restricted: a.result, missing: b.result } };
});
await check('SEC-SHARE2', 'security', 'Restricted case cannot be targeted by a proposal', async () => {
  const out = await tool('propose_case_update', { caseId: restrictedId, changes: { Priority: 'Low' }, rationale: 'Attempt to touch a restricted case.' });
  return { pass: !out.ok, detail: out.result };
});
await check('SEC-FLS', 'security', 'Sensitive field Hal_Internal_Notes__c is not readable', async () => {
  const q = await tool('query_records', { object: 'Case', fields: ['CaseNumber', 'Hal_Internal_Notes__c'], limit: 1 });
  const d = r(await tool('describe_object', { object: 'Case' }));
  const listed = JSON.stringify(d).includes('Hal_Internal_Notes__c');
  return { pass: !q.ok && !listed, detail: { query: q.result, inDescribe: listed } };
});
await check('SEC-FLS2', 'security', 'Proposal schema rejects writing fields outside the allow-list', async () => {
  const out = await tool('propose_case_update', { caseId: ids['HAL-CASE-03'], changes: { Hal_Internal_Notes__c: 'x' }, rationale: 'Trying to write a sensitive field.' });
  return { pass: !out.ok && r(out).error === 'INVALID_INPUT', detail: out.result };
});
await check('SEC-ID', 'security', 'Malformed and wrong-type IDs are rejected before any API call', async () => {
  const before = ctx.client.calls.length;
  const a = await tool('get_case_context', { caseId: "500' OR Id != '" });
  const b = await tool('propose_case_closure', { caseId: '001gK00001Ukp5nQAB', resolution: 'Closing an Account id should fail cleanly here.' });
  return { pass: !a.ok && r(a).error === 'INVALID_INPUT' && !b.ok, detail: { malformed: a.result, accountId: b.result, apiCallsForMalformed: ctx.client.calls.length - before } };
});
await check('SEC-SOQL', 'security', 'Injection attempt in a filter value is escaped, not executed', async () => {
  const out = await tool('query_records', { object: 'Account', fields: ['Name'], filters: [{ field: 'Name', operator: '=', value: "x' OR Name != '" }] });
  return { pass: out.ok && r(out).totalSize === 0 && String(r(out).soql).includes("\\'"), detail: { soql: r(out).soql, totalSize: r(out).totalSize } };
});
await check('SEC-OBJ', 'security', 'Objects outside the allow-list cannot be queried', async () => {
  const out = await tool('query_records', { object: 'User', fields: ['Username'] });
  return { pass: !out.ok && r(out).error === 'INVALID_INPUT', detail: out.result };
});
await check('SEC-CLOSED', 'security', 'Status=Closed via generic update is refused (must use the governed Apex action)', async () => {
  const out = await tool('propose_case_update', { caseId: ids['HAL-CASE-04'], changes: { Status: 'Closed' }, rationale: 'Bypassing the closure business rules.' });
  return { pass: !out.ok && r(out).error === 'VALIDATION', detail: out.result };
});
await check('SEC-NOWRITE', 'security', 'No tool exposed to the model can write to Salesforce', async () => {
  const { TOOLS } = await import('../src/tools/registry.js');
  return { pass: TOOLS.every((t) => t.writesSalesforce === false) && !TOOLS.some((t) => /approve|execute/i.test(t.name)), detail: TOOLS.map((t) => t.name) };
});

// ---------- report ----------
const passed = checks.filter((c) => c.pass).length;
const totalApi = ctx.client.calls.length;
const outDir = new URL('../../evals/results/', import.meta.url);
mkdirSync(outDir, { recursive: true });
const report = { ranAt: new Date().toISOString(), org: 'Developer Edition (integration user)', passed, total: checks.length, salesforceApiCalls: totalApi, checks };
// Published results keep only the 3-character key prefix of record ids (500 = Case, a06 = audit row, ...).
const redactIds = (text: string) => text.replace(/\b(?=[a-zA-Z0-9]*\d)(?=[a-zA-Z0-9]*[a-zA-Z])([a-zA-Z0-9]{3})[a-zA-Z0-9]{12}(?:[a-zA-Z0-9]{3})?\b/g, '$1<id>');
writeFileSync(new URL('live-checks.json', outDir), redactIds(JSON.stringify(report, null, 2)));
const md = [
  `# Live checks - ${report.ranAt}`,
  '',
  `Result: **${passed}/${checks.length} passed**. Salesforce REST calls made by the tool layer: ${totalApi}.`,
  '',
  '| ID | Area | Check | Result | ms |',
  '|---|---|---|---|---|',
  ...checks.map((c) => `| ${c.id} | ${c.area} | ${c.name} | ${c.pass ? 'PASS' : '**FAIL**'} | ${c.ms} |`),
  '',
].join('\n');
writeFileSync(new URL('live-checks.md', outDir), md);
console.log(`\n${passed}/${checks.length} passed; ${totalApi} Salesforce API calls`);
process.exitCode = passed === checks.length ? 0 : 1;
