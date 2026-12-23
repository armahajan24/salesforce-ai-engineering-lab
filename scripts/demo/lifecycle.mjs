#!/usr/bin/env node
// Runs the flagship through its whole lifecycle and records what happened: status, duration and evidence per step.
//
//   npm run demo                               offline steps only (no org, no model)
//   npm run demo -- --org                      adds check-only validation, MCP and the headless app on the dev org
//   npm run demo -- --org --chat               adds one natural-language request (Prompt Builder in the org)
//   npm run test:org                           check-only validation and Apex tests only
//   options: --scripted-approval (unattended; recorded as such)   --out <file>
//
// Nothing here deploys. Skipped steps are recorded as skipped, never as passed.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import toolkitScan from '../../packages/engineering-toolkit/plugins/sf-ai-toolkit/lib/scan.js';
import toolkitPreflight from '../../packages/engineering-toolkit/plugins/sf-ai-toolkit/lib/preflight.js';
import { analyzeChange } from '../../packages/architecture-advisor/src/lib/impact.mjs';
import { buildInventory, counts } from '../../packages/architecture-advisor/src/lib/inventory.mjs';
import { loadRequirement } from '../../packages/architecture-advisor/src/lib/requirements.mjs';
import { runDefects } from '../../packages/testing-framework/framework/flagship/run-defects.mjs';
import { LAB_ROOT } from '../../packages/shared/src/config.mjs';
import { deployFlagship } from '../org-validate.mjs';
import { checkDesign } from './check-design.mjs';
import { writePullRequest } from './pull-request.mjs';
import { seed } from './seed.mjs';

const argv = process.argv.slice(2);
const at = (...p) => path.join(LAB_ROOT, ...p);
const PROJECT = at('salesforce');
const SOURCE = at('salesforce', 'force-app');
const onlyOrg = argv.includes('--only') && argv[argv.indexOf('--only') + 1] === 'org';
const ORG = argv.includes('--org') || onlyOrg;
const outFile = argv.includes('--out') ? path.resolve(argv[argv.indexOf('--out') + 1]) : at('results', 'flagship', ORG ? 'lifecycle-org.json' : 'lifecycle-offline.json');

const steps = [];
async function step(n, name, module, fn, { needsOrg = false, manual = null } = {}) {
  if (onlyOrg && n !== 9) return null;
  if (needsOrg && !ORG) {
    steps.push({ n, name, module, status: 'skipped', reason: 'needs --org' });
    console.log(`${String(n).padStart(2)}  SKIP  ${name} (needs --org)`);
    return null;
  }
  const t0 = Date.now();
  let r;
  try {
    r = await fn();
  } catch (e) {
    r = { ok: false, evidence: { error: e.message } };
  }
  steps.push({ n, name, module, status: r.ok ? 'passed' : 'failed', ms: Date.now() - t0, ...(manual ? { note: manual } : {}), evidence: r.evidence });
  console.log(`${String(n).padStart(2)}  ${r.ok ? 'PASS' : 'FAIL'}  ${name} (${((Date.now() - t0) / 1000).toFixed(1)}s)`);
  return r;
}

const sh = (cmd, cwd) =>
  new Promise((resolve) => {
    const child = spawn(cmd, { cwd, shell: true, env: { ...process.env, NO_COLOR: '1' }, stdio: ['inherit', 'pipe', 'pipe'] });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (d) => (stdout += d));
    child.stderr.on('data', (d) => {
      stderr += d;
      if (cmd.includes('service-request-demo')) process.stderr.write(d);
    });
    child.on('close', (code) => resolve({ code, stdout, stderr }));
  });

const started = new Date();
await step(1, 'Requirement is structured and testable', 'architecture-advisor', () => {
  const file = at('salesforce', 'requirements', 'REQ-101-service-requests.md');
  const req = loadRequirement(file);
  const criteria = (fs.readFileSync(file, 'utf8').match(/^\| AC-\d+ /gm) || []).length;
  return { ok: criteria > 0 && !!(req.facts?.id || req.id || req), evidence: { id: 'REQ-101', acceptanceCriteria: criteria } };
});
await step(2, 'Existing metadata discovered', 'architecture-advisor', () => {
  const c = counts(buildInventory(at('packages', 'headless-ai', 'force-app')));
  return { ok: Object.values(c).some((v) => v > 0), evidence: c };
});
await step(3, 'Design invents nothing and is complete', 'architecture-advisor', () => {
  const r = checkDesign();
  return { ok: r.ok, evidence: r };
});
await step(4, 'Implementation passes preflight', 'engineering-toolkit', () => {
  const r = toolkitPreflight.preflight(PROJECT, {});
  const blocking = (r.findings || []).filter((f) => f.severity === 'CRITICAL' || f.severity === 'HIGH');
  return { ok: blocking.length === 0, evidence: { built: counts(buildInventory(SOURCE)), blocking } };
}, { manual: 'The code was written by Claude Code in an interactive session, not by this script.' });
await step(5, 'Static analysis has no high or critical finding', 'engineering-toolkit', () => {
  const results = toolkitScan.scanPaths([SOURCE]);
  const findings = results.flatMap((r) => r.findings.map((f) => ({ rule: f.rule, severity: f.severity, file: path.basename(r.file) })));
  return { ok: !results.some((r) => r.error) && !findings.some((f) => ['CRITICAL', 'HIGH'].includes(f.severity)), evidence: { files: results.length, findings } };
});
await step(6, 'Component and tool tests pass', 'testing-framework', async () => {
  const [lwc, app] = await Promise.all([sh('npx sfdx-lwc-jest -- --config jest.config.cjs', PROJECT), sh('npx vitest run test/serviceRequests.test.ts', at('packages', 'headless-ai', 'app'))]);
  const n = (t) => Number(/Tests:?\s+(?:\d+ failed[,|\s]+)?(\d+) passed/.exec(t)?.[1] ?? 0);
  return { ok: lwc.code === 0 && app.code === 0, evidence: { jestPassed: n(lwc.stdout + lwc.stderr), vitestPassed: n(app.stdout) } };
});
await step(7, 'Seeded defects are caught by the layer that should catch them', 'testing-framework', async () => {
  const r = await runDefects();
  const recorded = at('results', 'flagship', 'seeded-defects.json');
  const org = fs.existsSync(recorded) ? JSON.parse(fs.readFileSync(recorded, 'utf8')) : null;
  return {
    ok: r.unexpectedMisses.length === 0,
    evidence: { thisRun: `${r.detected}/${r.total} by ${r.layers.join(', ')}`, unexpectedMisses: r.unexpectedMisses, ...(org ? { recordedWithApexLayer: `${org.detected}/${org.total}` } : {}) },
  };
});
await step(8, 'Security and impact reviewed', 'engineering-toolkit + architecture-advisor', () => {
  const inv = buildInventory(SOURCE);
  const ai = inv.permissionSets.SRM_Integration;
  const perms = Object.entries(ai.objects.SRM_Service_Request__c || {}).filter(([, v]) => v === true).map(([k]) => k);
  const impact = analyzeChange(PROJECT, SOURCE, ['SRM_Service_Request__c.Priority__c', 'SRM_Service_Request__c.Status__c']);
  return {
    ok: !perms.some((p) => /delete|create|all/i.test(p)),
    evidence: { aiObjectPermissions: perms, impact: impact.map((i) => ({ target: i.target, risk: i.risk, dependents: i.components.length, confirmedByBothMethods: i.foundByBoth })) },
  };
});
await step(9, 'Check-only validation and Apex tests in the dev org', 'engineering-toolkit', () => {
  const r = deployFlagship();
  return { ok: r.ok, evidence: r };
}, { needsOrg: true });
let runtime = null;
await step(11, 'Exposed over MCP and used through the headless app', 'headless-ai', async () => {
  seed();
  const flags = ['--scripted-approval', '--chat'].filter((f) => argv.includes(f)).join(' ');
  const r = await sh(`npx tsx scripts/service-request-demo.ts ${flags}`, at('packages', 'headless-ai', 'app'));
  runtime = JSON.parse(r.stdout.slice(r.stdout.indexOf('{"approval"')));
  return { ok: r.code === 0, evidence: { passed: `${runtime.passed}/${runtime.total}`, approval: runtime.approval, steps: runtime.steps } };
}, { needsOrg: true });
if (!onlyOrg) {
  const confirmation = runtime?.steps.find((s) => /onfirm(ation given|ed both)/.test(s.name));
  steps.push({ n: 13, name: runtime?.approval === 'scripted' ? 'Approval gate before every write (approved by a script, not a person)' : 'Human confirmation before every write', module: 'headless-ai', status: !runtime ? 'skipped' : confirmation?.ok ? 'passed' : 'failed', ...(runtime ? { note: runtime.approval === 'scripted' ? 'Scripted approval: shows that the gate works, not that a person reviewed the change.' : 'Approved by a person in the terminal.' } : { reason: 'needs --org' }) });
}
await step(10, 'Pull request description prepared', 'repository', () => {
  const file = writePullRequest(steps, { org: ORG });
  return { ok: fs.existsSync(file), evidence: { file: path.relative(LAB_ROOT, file).replace(/\\/g, '/'), opened: false } };
});

steps.sort((a, b) => a.n - b.n);
const tally = (s) => steps.filter((x) => x.status === s).length;
const report = { flagship: 'service-request-management', startedAt: started.toISOString(), totalMs: Date.now() - started.getTime(), org: ORG, passed: tally('passed'), failed: tally('failed'), skipped: tally('skipped'), steps };
if (!onlyOrg) {
  fs.mkdirSync(path.dirname(outFile), { recursive: true });
  fs.writeFileSync(outFile, JSON.stringify(report, null, 2) + '\n');
}
if (onlyOrg) console.log(JSON.stringify(steps[0].evidence, null, 2));
console.log(`\n${report.passed} passed, ${report.failed} failed, ${report.skipped} skipped in ${(report.totalMs / 1000).toFixed(0)}s${onlyOrg ? '' : `. Trace: ${path.relative(process.cwd(), outFile)}`}`);
process.exitCode = report.failed ? 1 : 0;
