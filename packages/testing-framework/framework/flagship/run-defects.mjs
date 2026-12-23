#!/usr/bin/env node
// Seeded-defect check for the flagship app: break a copy of it, then see which layer notices.
//   static : the engineering toolkit's analyzers report something new
//   jest   : the component tests fail
//   apex   : the Apex tests fail in a check-only validation (nothing is saved in the org)
//
//   node framework/flagship/run-defects.mjs [--org] [--out <file>]
//
// Org runs are grouped so that one validation carries at most one defect per Apex test class; a failure is
// credited to a defect only through the test class that covers its component.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import scan from '../../../engineering-toolkit/plugins/sf-ai-toolkit/lib/scan.js';
import { ROOT, listFiles, readJson, writeJson } from '../lib/util.mjs';

const manifest = readJson(path.join(ROOT, 'defects', 'service-requests.json'));
const APP = path.resolve(ROOT, manifest.app);
const WORK = path.join(ROOT, '.work', 'flagship'); // Jest needs its files inside the repository
const ORG_GROUPS = [['SRM-01', 'SRM-02', 'SRM-05'], ['SRM-03', 'SRM-06', 'SRM-09'], ['SRM-04'], ['SRM-10']];
const TEST_CLASS = { SrmResolutionService: 'SrmResolutionServiceTest', SrmRequestController: 'SrmRequestControllerTest', SRM_Request_Intake: 'SrmRequestIntakeFlowTest', SRM_Integration: 'SrmResolutionServiceTest' };

function materialize(dir, defects) {
  fs.rmSync(dir, { recursive: true, force: true });
  for (const rel of listFiles(path.join(APP, 'force-app'))) {
    const dst = path.join(dir, 'force-app', rel);
    fs.mkdirSync(path.dirname(dst), { recursive: true });
    fs.copyFileSync(path.join(APP, 'force-app', rel), dst);
  }
  for (const f of ['sfdx-project.json', '.forceignore', 'jest.config.cjs']) fs.copyFileSync(path.join(APP, f), path.join(dir, f));
  for (const d of defects) {
    const file = path.join(dir, d.file);
    let text = fs.readFileSync(file, 'utf8').replace(/\r\n/g, '\n');
    for (const e of d.edits) {
      if (text.split(e.from).length !== 2) throw new Error(`${d.id}: snippet must occur exactly once in ${d.file}`);
      text = text.replace(e.from, () => e.to);
    }
    fs.writeFileSync(file, text);
  }
}

const ruleCounts = (dir) => {
  const counts = {};
  for (const r of scan.scanPaths([path.join(dir, 'force-app')])) for (const f of r.findings) counts[f.rule] = (counts[f.rule] || 0) + 1;
  return counts;
};

const require = createRequire(path.join(ROOT, 'package.json'));
const JEST = path.join(path.dirname(require.resolve('jest/package.json')), 'bin', 'jest.js');
const runJest = (dir) =>
  new Promise((resolve) => {
    const child = spawn(process.execPath, [JEST, '--config', path.join(dir, 'jest.config.cjs'), '--rootDir', dir, '--ci', '--silent', '--json', '--no-watchman', '--runInBand'], { cwd: dir, stdio: ['ignore', 'pipe', 'ignore'] });
    let out = '';
    child.stdout.on('data', (d) => (out += d));
    child.on('close', () => {
      if (!out.includes('{')) throw new Error(`Jest produced no result in ${dir}`);
      const r = JSON.parse(out.slice(out.indexOf('{')));
      resolve({ passed: r.numPassedTests, failed: r.testResults.flatMap((t) => t.assertionResults.filter((a) => a.status === 'failed').map((a) => a.title)), suiteErrors: r.numRuntimeErrorTestSuites });
    });
  });

export async function runDefects({ org = false } = {}) {
  const started = Date.now();
  const clean = path.join(WORK, 'clean');
  materialize(clean, []);
  const base = ruleCounts(clean);
  const lwc = manifest.defects.filter((d) => d.file.includes('/lwc/'));
  const results = manifest.defects.map((d) => ({ id: d.id, title: d.title, category: d.category, expectedBy: d.expectedBy, caughtBy: [], evidence: {} }));
  const byId = Object.fromEntries(results.map((r) => [r.id, r]));

  for (const d of manifest.defects) {
    const dir = path.join(WORK, d.id);
    materialize(dir, [d]);
    const now = ruleCounts(dir);
    const added = Object.keys(now).filter((rule) => now[rule] > (base[rule] || 0));
    if (added.length) {
      byId[d.id].caughtBy.push('static');
      byId[d.id].evidence.static = added;
    }
  }
  const [cleanJest, ...jest] = await Promise.all([clean, ...lwc.map((d) => path.join(WORK, d.id))].map(runJest));
  if (cleanJest.failed.length || cleanJest.suiteErrors) throw new Error('component tests fail on the unmodified app');
  lwc.forEach((d, i) => {
    if (!jest[i].failed.length || jest[i].suiteErrors) return;
    byId[d.id].caughtBy.push('jest');
    byId[d.id].evidence.jest = jest[i].failed;
  });

  const orgRuns = [];
  if (org) {
    const { deployFlagship } = await import('../../../../scripts/org-validate.mjs');
    for (const group of ORG_GROUPS) {
      // Outside the repository: the sf CLI silently skips git-ignored paths.
      const dir = path.join(os.tmpdir(), 'sfai-flagship', group.join('_'));
      const defects = group.map((id) => manifest.defects.find((d) => d.id === id));
      materialize(dir, defects);
      const r = deployFlagship({ projectDir: dir });
      const compileErrors = r.failures.filter((f) => f.component);
      orgRuns.push({ group, tests: r.tests, compileErrors, ms: r.ms });
      if (compileErrors.length || !r.tests.run) continue; // not evidence about the tests
      for (const d of defects) {
        const component = path.basename(d.file).split('.')[0];
        const hits = r.failures.filter((f) => f.test?.startsWith(`${TEST_CLASS[component]}.`)).map((f) => f.test);
        if (hits.length) {
          byId[d.id].caughtBy.push('apex');
          byId[d.id].evidence.apex = hits;
        }
      }
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }
  const checkable = results.filter((r) => org || r.expectedBy.some((l) => l !== 'apex'));
  return {
    app: 'salesforce/ (service request management)',
    layers: ['static', 'jest', ...(org ? ['apex'] : [])],
    detected: results.filter((r) => r.caughtBy.length).length,
    total: results.length,
    notCheckedWithoutOrg: results.length - checkable.length,
    unexpectedMisses: results.flatMap((r) => r.expectedBy.filter((l) => (l !== 'apex' || org) && !r.caughtBy.includes(l)).map((l) => `${r.id} by ${l}`)),
    results,
    orgRuns,
    ms: Date.now() - started,
  };
}

if (process.argv[1] && path.basename(process.argv[1]) === 'run-defects.mjs') {
  const out = await runDefects({ org: process.argv.includes('--org') });
  for (const r of out.results) console.log(`${r.id}  ${(r.caughtBy.join('+') || '-').padEnd(12)} ${r.title}`);
  console.log(`\n${out.detected}/${out.total} detected by ${out.layers.join(', ')}; expected but missed: ${out.unexpectedMisses.join(', ') || 'none'}`);
  process.exitCode = out.unexpectedMisses.length ? 1 : 0;
  const at = process.argv.indexOf('--out');
  if (at > 0) writeJson(path.resolve(process.argv[at + 1]), out);
}
