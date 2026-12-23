// Harness self-check (no org needed). Fails if the framework can no longer tell a correct app
// from a defective one:
//   1. the defect manifest builds every variant
//   2. flow lint flags the planted Flow defect in SHIPPED and not in FIXED
//   3. the reference Jest suite passes on FIXED and fails on every LWC single-fault variant,
//      and the strict combobox stub fails the LWC-01 variant
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { ROOT, WORK, readJson } from './lib/util.mjs';
import { validateManifest, materialize } from './lib/variants.mjs';
import { lintFlow } from './flow-lint/flow-lint.mjs';

const fail = [];
const problems = validateManifest();
if (problems.length) fail.push(...problems);

const FLOW = 'force-app/main/default/flows/TF_Order_Escalation.flow-meta.xml';
const has = (v) => lintFlow(materialize(v).get(FLOW)).some((f) => f.rule === 'FL001' && f.element === 'Create_Audit');
if (!has('shipped')) fail.push('flow lint missed FLW-01 in shipped');
if (has('fixed')) fail.push('flow lint flags FLW-01 in fixed');

const OUT = path.join(WORK, 'selfcheck-jest');
const r = spawnSync(process.execPath, [path.join(ROOT, 'framework', 'jest', 'run-matrix.mjs'), '--only-reference', '--force'], { cwd: ROOT, encoding: 'utf8', env: { ...process.env, TF_JEST_OUT: OUT } });
if (r.status !== 0) fail.push('jest matrix crashed: ' + r.stderr.slice(0, 500));
const res = (label, stubs) => readJson(path.join(OUT, `${label}__${stubs}.json`)).perRun.REF;
const fixed = res('fixed', 'default');
if (fixed.failed || fixed.suiteErrors.length) fail.push('reference Jest suite fails on FIXED');
for (const v of ['fixed+LWC-01', 'fixed+LWC-02']) if (!res(v, 'default').failed) fail.push(`reference Jest suite misses ${v}`);
if (!res('fixed+LWC-01', 'strict').failed) fail.push('strict stub misses LWC-01');

if (fail.length) {
  console.error('SELF-CHECK FAILED\n' + fail.join('\n'));
  process.exit(1);
}
console.log('self-check OK: manifest, flow lint and Jest harness behave as specified');
