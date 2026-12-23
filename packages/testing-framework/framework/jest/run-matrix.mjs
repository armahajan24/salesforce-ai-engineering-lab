// Runs every run's tfOrderTable Jest tests against each LWC variant and JS mutant, with the
// default sfdx-lwc-jest stubs and with the strict stubs in framework/jest-strict-stubs.
//
//   node framework/jest/run-matrix.mjs [--only-reference] [--mutants] [--force]
//
// Writes experiments/results/jest-matrix/<variant>__<stubs>.json
import fs from 'node:fs';
import { spawn } from 'node:child_process';
import path from 'node:path';
import { createRequire } from 'node:module';
import os from 'node:os';
import { ROOT, readJson, writeJson, listFiles } from '../lib/util.mjs';

import { materialize } from '../lib/variants.mjs';

const args = process.argv.slice(2);
const OUT = process.env.TF_JEST_OUT || path.join(ROOT, 'experiments', 'results', 'jest-matrix');
const RUNS_DIR = path.join(ROOT, 'experiments', 'runs');
const CMP = 'force-app/main/default/lwc/tfOrderTable/';
// Resolve through Node so it works both standalone and hoisted in the lab workspace.
const requireFromRoot = createRequire(path.join(ROOT, 'package.json'));
const JEST_BIN = path.join(path.dirname(requireFromRoot.resolve('jest/package.json')), 'bin', 'jest.js');
const LWC_JEST_CONFIG = requireFromRoot.resolve('@salesforce/sfdx-lwc-jest/config');
const MODULES_ROOT = JEST_BIN.slice(0, JEST_BIN.lastIndexOf(`${path.sep}node_modules${path.sep}`));
// Stored messages must not leak local paths (they contain the OS user name).
const scrub = (m) => [ROOT, MODULES_ROOT].reduce((t, dir) => t.split(dir).join('<repo>'), String(m || '')).split(os.homedir()).join('<home>').replace(/[A-Z]:\\Users\\[^\\\s]+/gi, '<home>');
const STRICT = path.join(ROOT, 'framework', 'jest-strict-stubs', 'combobox', 'combobox.js').split(path.sep).join('/');

// Collect test sources: the reference suite plus every run that produced Jest tests.
export function testSources() {
  const sources = [{ runId: 'REF', dir: path.join(ROOT, 'reference-tests', 'lwc', '__tests__') }];
  if (!args.includes('--only-reference') && fs.existsSync(RUNS_DIR)) {
    for (const runId of fs.readdirSync(RUNS_DIR).sort()) {
      const dir = path.join(RUNS_DIR, runId, 'generated', CMP, '__tests__');
      if (fs.existsSync(dir) && listFiles(dir).some((f) => f.endsWith('.test.js'))) sources.push({ runId, dir });
    }
  }
  return sources;
}

// Generated tests import 'c/tfOrderTable'; point that at the per-run copy of the variant.
function rewriteImports(src) {
  return src.replace(/(['"])c\/tfOrderTable\1/g, "'../tfOrderTable'");
}

// Each variant has its own directory, config and output file, so the Jest processes are independent.
const PARALLEL = Number(process.env.TF_JEST_PARALLEL) || Math.max(1, Math.min(4, Math.floor(os.availableParallelism() / 3)));

function runNode(argv, cwd) {
  const started = Date.now();
  return new Promise((resolve) => {
    const child = spawn(process.execPath, argv, { cwd, stdio: ['ignore', 'ignore', 'pipe'] });
    let stderr = '';
    child.stderr.on('data', (d) => (stderr += d));
    child.on('close', () => resolve({ stderr, ms: Date.now() - started }));
  });
}

// Runs jobs with bounded concurrency and returns results in input order, so output stays stable.
async function pool(jobs) {
  const out = new Array(jobs.length);
  let next = 0;
  await Promise.all(Array.from({ length: PARALLEL }, async () => { while (next < jobs.length) { const i = next++; out[i] = await jobs[i](); } }));
  return out;
}

async function runOne(label, variantName, mutation, stubs, sources) {
  const outFile = path.join(OUT, `${label}__${stubs}.json`);
  if (fs.existsSync(outFile) && !args.includes('--force')) return readJson(outFile);
  const files = materialize(variantName, mutation);
  const JWORK = path.join(ROOT, '.work', 'jest'); // inside the repo: jest mocks do not hoist for tests outside rootDir's project
  const safe = `${label}__${stubs}`.replace(/[^A-Za-z0-9_-]/g, '_');
  const root = path.join(JWORK, safe);
  fs.rmSync(root, { recursive: true, force: true });
  for (const s of sources) {
    const cdir = path.join(root, s.runId, 'tfOrderTable');
    fs.mkdirSync(path.join(cdir, '__tests__'), { recursive: true });
    for (const [rel, content] of files) if (rel.startsWith(CMP)) fs.writeFileSync(path.join(cdir, rel.slice(CMP.length)), content);
    for (const rel of listFiles(s.dir)) {
      const dst = path.join(cdir, '__tests__', rel);
      fs.mkdirSync(path.dirname(dst), { recursive: true });
      const content = fs.readFileSync(path.join(s.dir, rel), 'utf8');
      fs.writeFileSync(dst, rel.endsWith('.js') ? rewriteImports(content) : content);
    }
  }
  const config = {
    rootDir: root.split(path.sep).join('/'),
    testMatch: ['**/__tests__/**/*.test.js'],
    moduleNameMapper: stubs === 'strict' ? { '^lightning/combobox$': STRICT } : {},
    testTimeout: 15000
  };
  const cfgFile = path.join(JWORK, safe + '.config.cjs');
  fs.writeFileSync(
    cfgFile,
    `const { jestConfig } = require(${JSON.stringify(LWC_JEST_CONFIG)});\n` +
      `module.exports = { ...jestConfig, ...${JSON.stringify(config)} };\n`
  );
  const jsonOut = path.join(JWORK, safe + '.result.json');
  fs.rmSync(jsonOut, { force: true });
  const r = await runNode([JEST_BIN, '--config', cfgFile, '--json', '--outputFile', jsonOut, '--ci', '--silent', '--no-watchman', '--maxWorkers=2'], ROOT);
  if (!fs.existsSync(jsonOut)) throw new Error(`jest produced no result for ${label}: ${r.stderr.slice(0, 1500)}`);
  const res = readJson(jsonOut);
  const perRun = {};
  for (const tr of res.testResults) {
    const rel = path.relative(root, tr.name).split(path.sep);
    const runId = rel[0];
    perRun[runId] ||= { passed: 0, failed: 0, suiteErrors: [], tests: [] };
    const pr = perRun[runId];
    if (tr.status === 'failed' && !tr.assertionResults.length) pr.suiteErrors.push(scrub(tr.message).slice(0, 600));
    for (const a of tr.assertionResults) {
      pr.tests.push({ file: rel.slice(-1)[0], title: a.fullName, status: a.status, message: scrub((a.failureMessages || []).join('\n')).slice(0, 300) });
      if (a.status === 'passed') pr.passed++;
      else if (a.status === 'failed') pr.failed++;
    }
  }
  const out = { variant: label, base: variantName, mutation: mutation || null, stubs, ms: r.ms, perRun };
  writeJson(outFile, out);
  return out;
}

const sources = testSources();
const variants = ['shipped', 'fixed', 'fixed+LWC-01', 'fixed+LWC-02'];
const matrix = ['default', 'strict'].flatMap((stubs) => variants.map((v) => ({ v, stubs })));
const outcomes = await pool(matrix.map(({ v, stubs }) => () => runOne(v, v, null, stubs, sources)));
matrix.forEach(({ v, stubs }, i) => {
  const s = Object.entries(outcomes[i].perRun).map(([k, x]) => `${k}:${x.passed}/${x.passed + x.failed}${x.suiteErrors.length ? '!' : ''}`).join(' ');
  console.log(`${v} [${stubs}] ${s}`);
});
if (args.includes('--mutants')) {
  const mutants = readJson(path.join(ROOT, 'experiments', 'results', 'js-mutants.json'));
  const killed = await pool(mutants.map((m) => () => runOne(`mutant-${m.id}`, 'fixed', m, 'default', sources)));
  mutants.forEach((m, i) => {
    const killedBy = Object.entries(killed[i].perRun).filter(([, x]) => x.failed || x.suiteErrors.length).map(([k]) => k);
    console.log(`mutant ${m.id} (${m.op} line ${m.line}) killed by: ${killedBy.join(',') || '-'}`);
  });
}
