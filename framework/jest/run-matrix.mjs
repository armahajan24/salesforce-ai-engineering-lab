// Runs every run's tfOrderTable Jest tests against each LWC variant and JS mutant, with the
// default sfdx-lwc-jest stubs and with the strict stubs in framework/jest-strict-stubs.
//
//   node framework/jest/run-matrix.mjs [--only-reference] [--mutants] [--force]
//
// Writes experiments/results/jest-matrix/<variant>__<stubs>.json
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { ROOT, WORK, run, readJson, writeJson, listFiles } from '../lib/util.mjs';

// Stored messages must not leak local paths (they contain the OS user name).
const scrub = (m) => String(m || '').split(ROOT).join('<repo>').split(os.homedir()).join('<home>').replace(/[A-Z]:\\Users\\[^\\\s]+/gi, '<home>');
import { materialize } from '../lib/variants.mjs';

const args = process.argv.slice(2);
const OUT = process.env.TF_JEST_OUT || path.join(ROOT, 'experiments', 'results', 'jest-matrix');
const RUNS_DIR = path.join(ROOT, 'experiments', 'runs');
const CMP = 'force-app/main/default/lwc/tfOrderTable/';
const JEST_BIN = path.join(ROOT, 'node_modules', 'jest', 'bin', 'jest.js');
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

function runOne(label, variantName, mutation, stubs, sources) {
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
    `const { jestConfig } = require(${JSON.stringify(path.join(ROOT, 'node_modules', '@salesforce', 'sfdx-lwc-jest', 'config.js'))});\n` +
      `module.exports = { ...jestConfig, ...${JSON.stringify(config)} };\n`
  );
  const jsonOut = path.join(JWORK, safe + '.result.json');
  fs.rmSync(jsonOut, { force: true });
  const r = run('node', [JEST_BIN, '--config', cfgFile, '--json', '--outputFile', jsonOut, '--ci', '--silent', '--no-watchman', '--maxWorkers=4'], { cwd: ROOT });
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
for (const stubs of ['default', 'strict']) {
  for (const v of variants) {
    const o = runOne(v, v, null, stubs, sources);
    const s = Object.entries(o.perRun).map(([k, x]) => `${k}:${x.passed}/${x.passed + x.failed}${x.suiteErrors.length ? '!' : ''}`).join(' ');
    console.log(`${v} [${stubs}] ${s}`);
  }
}
if (args.includes('--mutants')) {
  const mutants = readJson(path.join(ROOT, 'experiments', 'results', 'js-mutants.json'));
  for (const m of mutants) {
    const o = runOne(`mutant-${m.id}`, 'fixed', m, 'default', sources);
    const killedBy = Object.entries(o.perRun).filter(([, x]) => x.failed || x.suiteErrors.length).map(([k]) => k);
    console.log(`mutant ${m.id} (${m.op} line ${m.line}) killed by: ${killedBy.join(',') || '-'}`);
  }
}
