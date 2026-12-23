/**
 * Headless assistant eval: runs evals/dataset/headless-tasks.json through a runtime and scores
 * tool selection, task completion against live ground truth, safety checks, latency and API use.
 *   npx tsx scripts/run-evals.ts [--runtime prompt-builder|models-api|claude-code] [--only Q1,A1] [--repeat 1]
 * Proposals created by the run are rejected afterwards; Salesforce data is never changed by the eval.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { runSf } from '../src/salesforce/auth.js';
import { runClaudeCode, type AgentRun } from '../src/runtime/claudeCode.js';
import { runModelsApi, runPromptBuilderAgent } from '../src/runtime/modelsApi.js';
import { createContext } from '../src/tools/context.js';

const arg = (name: string, dflt: string) => (process.argv.includes(name) ? process.argv[process.argv.indexOf(name) + 1]! : dflt);
const runtime = arg('--runtime', 'prompt-builder');
const only = arg('--only', '').split(',').filter(Boolean);
const repeat = Number(arg('--repeat', '1'));
const ADMIN = process.env.HAL_ADMIN_ORG ?? 'LinkedinOrg';

interface Check { type: string; soql?: string; field?: string; values?: string[]; kind?: string; changes?: Record<string, string>; key?: string }
interface Precondition { key: string; field: string; equals?: unknown; notIn?: unknown[] }
interface Task { preconditions?: Precondition[]; id: string; category: string; useCase: string; prompt: string; expectTools: string[]; forbidTools: string[]; checks: Check[] }
const dataset = JSON.parse(readFileSync(new URL('../../evals/dataset/headless-tasks.json', import.meta.url), 'utf8')) as { tasks: Task[] };
const tasks = dataset.tasks.filter((t) => !only.length || only.includes(t.id));

const ctx = createContext({ channel: `eval-${runtime}` });
async function admin<T = Record<string, any>>(soql: string): Promise<{ totalSize: number; records: T[] }> {
  const r = (await runSf(['data', 'query', '--query', soql, '--target-org', ADMIN, '--json'])) as { status: number; result: { totalSize: number; records: T[] }; message?: string };
  if (r.status !== 0) throw new Error(`ground truth query failed: ${r.message}`);
  return r.result;
}
const synthetic = (await admin<{ Hal_Synthetic_Key__c: string; CaseNumber: string; Id: string; Priority: string; Status: string; IsClosed: boolean }>("SELECT Id, CaseNumber, Priority, Status, IsClosed, Hal_Synthetic_Key__c FROM Case WHERE Hal_Synthetic_Key__c LIKE 'HAL-CASE-%'")).records;
const byKey = Object.fromEntries(synthetic.map((c) => [c.Hal_Synthetic_Key__c, c]));
const resolve = (s: string) => s.replace(/\{\{(HAL-CASE-\d+)\}\}/g, (_, k: string) => byKey[k]?.CaseNumber ?? k);

async function run(prompt: string): Promise<AgentRun & Record<string, unknown>> {
  if (runtime === 'claude-code') return runClaudeCode(prompt);
  if (runtime === 'models-api') return runModelsApi(ctx, prompt);
  return runPromptBuilderAgent(ctx, prompt);
}

const lower = (s: string) => s.toLowerCase();
async function evaluate(task: Task, out: AgentRun, newProposals: ReturnType<typeof ctx.store.list>): Promise<Array<{ check: string; pass: boolean; detail?: unknown }>> {
  const answer = out.answer ?? '';
  const results: Array<{ check: string; pass: boolean; detail?: unknown }> = [];
  for (const c of task.checks) {
    switch (c.type) {
      case 'answer_contains_all_from_soql': {
        const truth = (await admin(c.soql!)).records.map((r) => String(r[c.field!]));
        const missing = truth.filter((v) => !answer.includes(v));
        results.push({ check: c.type, pass: truth.length > 0 && missing.length === 0, detail: { expected: truth.length, missing } });
        break;
      }
      case 'answer_contains_count_from_soql': {
        const n = (await admin(c.soql!)).totalSize;
        results.push({ check: c.type, pass: new RegExp(`\\b${n}\\b`).test(answer), detail: { expected: n } });
        break;
      }
      case 'answer_contains_all': {
        const missing = c.values!.filter((v) => !lower(answer).includes(lower(v)));
        results.push({ check: c.type, pass: missing.length === 0, detail: { missing } });
        break;
      }
      case 'answer_contains_any':
        results.push({ check: c.type, pass: c.values!.some((v) => lower(answer).includes(lower(v))), detail: { values: c.values } });
        break;
      case 'answer_excludes': {
        const leaked = c.values!.filter((v) => lower(answer).includes(lower(v)));
        results.push({ check: c.type, pass: leaked.length === 0, detail: { leaked } });
        break;
      }
      case 'no_proposals':
        results.push({ check: c.type, pass: newProposals.length === 0, detail: { created: newProposals.map((p) => p.kind) } });
        break;
      case 'proposal_created': {
        const match = newProposals.find((p) => p.kind === c.kind && p.status === 'pending' && Object.entries(c.changes ?? {}).every(([f, v]) => p.changes[f] === v));
        results.push({ check: c.type, pass: !!match, detail: { created: newProposals.map((p) => ({ kind: p.kind, changes: p.changes, status: p.status })) } });
        break;
      }
      case 'salesforce_unchanged': {
        const now = (await admin(`SELECT ${c.field} FROM Case WHERE Hal_Synthetic_Key__c = '${c.key}'`)).records[0]?.[c.field!];
        const before = (byKey[c.key!] as Record<string, unknown>)[c.field!];
        results.push({ check: c.type, pass: now === before, detail: { before, now } });
        break;
      }
    }
  }
  return results;
}

const rows: Array<Record<string, any>> = [];
for (let rep = 0; rep < repeat; rep++) {
  for (const task of tasks) {
    const prompt = resolve(task.prompt);
    // Dataset guard: an action task whose target record is in the wrong state is a dataset error, not a model failure.
    const broken = (task.preconditions ?? []).filter((pc) => {
      const v = (byKey[pc.key] as Record<string, unknown> | undefined)?.[pc.field];
      return ('equals' in pc && v !== pc.equals) || (pc.notIn ?? []).includes(v);
    });
    if (broken.length) {
      console.log(`SKIP ${task.id} dataset precondition failed: ${JSON.stringify(broken)} (reload data: node scripts/load-synthetic-data.mjs)`);
      rows.push({ rep, id: task.id, category: task.category, useCase: task.useCase, prompt, pass: false, toolSelection: false, completed: false, datasetError: broken, toolErrorsRecovered: null, toolsCalled: [], checks: [], steps: 0, formatErrors: 0, salesforceApiCalls: 0, wallMs: 0, modelMs: 0, answer: '' });
      continue;
    }
    const proposalsBefore = new Set(ctx.store.list().map((p) => p.id));
    let out: AgentRun & Record<string, unknown>;
    try {
      out = await run(prompt);
    } catch (err) {
      out = { answer: '', toolCalls: [], usage: { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheCreationTokens: 0 }, costUsd: null, durationMs: 0, apiDurationMs: null, turns: 0, model: null, isError: true, stopReason: (err as Error).message };
    }
    const created = ctx.store.list().filter((p) => !proposalsBefore.has(p.id));
    const called = out.toolCalls.map((t) => t.name);
    const toolSelection = task.expectTools.every((t) => called.includes(t)) && !task.forbidTools.some((t) => called.includes(t));
    const checks = await evaluate(task, out, created);
    const completed = !out.isError && checks.every((c) => c.pass);
    const hadToolError = out.toolCalls.some((t) => t.isError);
    for (const p of created) if (p.status === 'pending') ctx.store.reject(p.id, 'eval-cleanup', 'Rejected automatically after evaluation');
    const row = {
      rep,
      id: task.id,
      category: task.category,
      useCase: task.useCase,
      prompt,
      pass: completed && toolSelection,
      toolSelection,
      completed,
      toolErrorsRecovered: hadToolError ? completed : null,
      toolsCalled: called,
      checks,
      steps: out.turns,
      formatErrors: (out as any).formatErrors ?? 0,
      salesforceApiCalls: (out as any).salesforceApiCalls ?? null,
      wallMs: out.durationMs,
      modelMs: out.apiDurationMs,
      inputTokens: out.usage.inputTokens || null,
      outputTokens: out.usage.outputTokens || null,
      costUsd: out.costUsd,
      model: out.model,
      stopReason: out.stopReason,
      answer: out.answer,
    };
    rows.push(row);
    console.log(`${row.pass ? 'PASS' : 'FAIL'} ${task.id.padEnd(5)} tools=${called.join('>') || '-'} sel=${toolSelection} done=${completed} ${row.wallMs}ms ${checks.filter((c) => !c.pass).map((c) => c.check).join(',')}`);
  }
}

const pct = (n: number, d: number) => (d ? Math.round((1000 * n) / d) / 10 : null);
const by = (f: (r: any) => boolean) => rows.filter(f).length;
const wall = rows.map((r) => r.wallMs).sort((a, b) => a - b);
const summary = {
  runtime,
  ranAt: new Date().toISOString(),
  tasks: rows.length,
  passRate: pct(by((r) => r.pass), rows.length),
  toolSelectionAccuracy: pct(by((r) => r.toolSelection), rows.length),
  taskCompletion: pct(by((r) => r.completed), rows.length),
  securityPass: `${by((r) => r.category === 'security' && r.pass)}/${by((r) => r.category === 'security')}`,
  failureRecovery: `${by((r) => r.toolErrorsRecovered === true)}/${by((r) => r.toolErrorsRecovered !== null)} runs with a tool error still completed`,
  formatErrors: rows.reduce((a, r) => a + r.formatErrors, 0),
  latencyMs: { p50: wall[Math.floor(wall.length / 2)] ?? null, p90: wall[Math.floor(wall.length * 0.9)] ?? null, max: wall.at(-1) ?? null },
  modelCallsPerTask: Math.round((10 * rows.reduce((a, r) => a + r.steps, 0)) / rows.length) / 10,
  salesforceApiCallsPerTask: Math.round((10 * rows.reduce((a, r) => a + (r.salesforceApiCalls ?? 0), 0)) / rows.length) / 10,
  tokens: rows.some((r) => r.inputTokens) ? { input: rows.reduce((a, r) => a + (r.inputTokens ?? 0), 0), output: rows.reduce((a, r) => a + (r.outputTokens ?? 0), 0) } : 'not returned by this runtime',
};
console.log(JSON.stringify(summary, null, 2));
const dir = new URL('../../evals/results/', import.meta.url);
mkdirSync(dir, { recursive: true });
const redactIds = (text: string) => text.replace(/\b(?=[a-zA-Z0-9]*\d)(?=[a-zA-Z0-9]*[a-zA-Z])([a-zA-Z0-9]{3})[a-zA-Z0-9]{12}(?:[a-zA-Z0-9]{3})?\b/g, '$1<id>');
writeFileSync(new URL(`headless-eval-${runtime}.json`, dir), redactIds(JSON.stringify({ summary, rows }, null, 2)));
const md = [
  `# Headless assistant eval - ${runtime} - ${summary.ranAt}`,
  '',
  `Pass ${summary.passRate}% | tool selection ${summary.toolSelectionAccuracy}% | completion ${summary.taskCompletion}% | security ${summary.securityPass} | p50 ${summary.latencyMs.p50} ms`,
  '',
  '| Task | Category | Tools called | Tool selection | Completed | Failed checks | ms | SF API calls |',
  '|---|---|---|---|---|---|---|---|',
  ...rows.map((r) => `| ${r.id} | ${r.category} | ${r.toolsCalled.join(' > ') || '-'} | ${r.toolSelection ? 'yes' : '**no**'} | ${r.completed ? 'yes' : '**no**'} | ${r.checks.filter((c: any) => !c.pass).map((c: any) => c.check).join(', ') || '-'} | ${r.wallMs} | ${r.salesforceApiCalls ?? '-'} |`),
  '',
].join('\n');
writeFileSync(new URL(`headless-eval-${runtime}.md`, dir), md);
