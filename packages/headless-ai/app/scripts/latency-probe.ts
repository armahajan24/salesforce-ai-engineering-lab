/**
 * Where does the time go in one natural-language request? Repeats one read-only question and splits the wall time
 * into model time (Prompt Builder in the org) and everything else (Salesforce reads, local work).
 * Usage: HAL_DOMAINS=service-requests npx tsx scripts/latency-probe.ts [samples=5] [--out file]
 */
import { writeFileSync } from 'node:fs';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

process.env.HAL_DATA_DIR = mkdtempSync(path.join(tmpdir(), 'hal-latency-'));
const { createContext } = await import('../src/tools/context.js');
const { runPromptBuilderAgent } = await import('../src/runtime/modelsApi.js');
const { runTool } = await import('../src/tools/registry.js');

const n = Number(process.argv[2]?.match(/^\d+$/)?.[0] ?? 5);
const ctx = createContext({ channel: 'latency-probe' });
const warm0 = Date.now();
await runTool(ctx, 'query_records', { object: 'SRM_Service_Request__c', fields: ['Name'], filters: [], limit: 1 });
const signInMs = Date.now() - warm0; // sign-in and schema are cached afterwards

const samples = [];
for (let i = 0; i < n; i++) {
  const run = await runPromptBuilderAgent(ctx, 'Which open service requests have Critical or High priority? List number, subject and due date.');
  const s = { wallMs: run.durationMs, modelMs: run.apiDurationMs ?? 0, modelCalls: run.turns, tools: run.toolCalls.map((t) => t.name) };
  samples.push(s);
  console.error(`${i + 1}/${n}  wall ${s.wallMs} ms, model ${s.modelMs} ms in ${s.modelCalls} call(s)`);
}
const median = (v: number[]) => [...v].sort((a, b) => a - b)[Math.floor(v.length / 2)]!;
const report = {
  measuredAt: new Date().toISOString(), runtime: 'prompt-builder', samples: n, firstRequestSetupMs: signInMs,
  medianWallMs: median(samples.map((s) => s.wallMs)), minWallMs: Math.min(...samples.map((s) => s.wallMs)), maxWallMs: Math.max(...samples.map((s) => s.wallMs)),
  medianModelMsPerCall: median(samples.map((s) => Math.round(s.modelMs / s.modelCalls))),
  modelShareOfWall: Number((samples.reduce((a, s) => a + s.modelMs, 0) / samples.reduce((a, s) => a + s.wallMs, 0)).toFixed(3)),
  runs: samples,
};
rmSync(process.env.HAL_DATA_DIR!, { recursive: true, force: true });
const at = process.argv.indexOf('--out');
if (at > 0) writeFileSync(process.argv[at + 1]!, JSON.stringify(report, null, 2) + '\n');
console.log(JSON.stringify(report, null, 2));
