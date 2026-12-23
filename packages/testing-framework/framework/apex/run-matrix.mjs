// Runs every deployed suite against every app variant (and optional Apex mutants).
// Only app files that differ from what is currently in the org are deployed for each variant.
//
//   node framework/apex/run-matrix.mjs [--variants shipped,fixed,...] [--mutants] [--coverage-per-run]
//
// Writes experiments/results/apex-matrix/<variant>.json
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { ROOT, WORK, readJson, writeJson } from '../lib/util.mjs';
import { materialize, variantNames } from '../lib/variants.mjs';
import { deploy, runApexTests, writeProject } from '../lib/org.mjs';

const args = process.argv.slice(2);
const OUT = path.join(ROOT, 'experiments', 'results', 'apex-matrix');
const STATE = path.join(WORK, 'org-app-state.json');
const compile = readJson(path.join(ROOT, 'experiments', 'results', 'apex-compile.json'));
const classes = Object.values(compile).flatMap((r) => r.deployed);
if (!classes.length) throw new Error('no compiled suites to run');

const hash = (s) => crypto.createHash('sha1').update(s).digest('hex');
const APEX_DIRS = ['force-app/main/default/classes/', 'force-app/main/default/flows/'];

function deployVariant(name, mutation) {
  const files = materialize(name, mutation);
  const state = fs.existsSync(STATE) ? readJson(STATE) : {};
  const changed = [...files].filter(([rel, c]) => APEX_DIRS.some((d) => rel.startsWith(d)) && state[rel] !== hash(c));
  if (!changed.length) return { ok: true, changed: [] };
  const dir = path.join(WORK, 'deploy-variant');
  fs.rmSync(dir, { recursive: true, force: true });
  writeProject(dir);
  for (const [rel, c] of changed) {
    fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true });
    fs.writeFileSync(path.join(dir, rel), c);
    if (rel.endsWith('.cls')) fs.writeFileSync(path.join(dir, rel + '-meta.xml'), files.get(rel + '-meta.xml'));
  }
  const r = deploy(dir, ['force-app']);
  if (r.ok) {
    for (const [rel, c] of changed) state[rel] = hash(c);
    writeJson(STATE, state);
  }
  return { ...r, changed: changed.map(([rel]) => rel) };
}

function runVariant(label, name, mutation) {
  const outFile = path.join(OUT, `${label}.json`);
  if (fs.existsSync(outFile) && !args.includes('--force')) {
    console.log(`${label}: cached`);
    return;
  }
  const d = deployVariant(name, mutation);
  if (!d.ok) {
    console.log(`${label}: DEPLOY FAILED ${JSON.stringify(d.failures || d.message)}`);
    writeJson(outFile, { variant: label, deployFailed: d.failures || d.message });
    return;
  }
  const t = runApexTests(classes);
  writeJson(outFile, { variant: label, base: name, mutation: mutation || null, deployedFiles: d.changed, ms: t.ms, summary: t.summary, error: t.message, tests: t.tests });
  console.log(`${label}: deployed ${d.changed.length} file(s); ${t.tests.length} tests, ${t.tests.filter((x) => x.outcome !== 'Pass').length} not passing, ${Math.round(t.ms / 1000)}s`);
}

let variants = args.includes('--variants') ? args[args.indexOf('--variants') + 1].split(',') : variantNames(['apex', 'flow']);
for (const v of variants) runVariant(v, v);

if (args.includes('--mutants')) {
  const mutants = readJson(path.join(ROOT, 'experiments', 'results', 'apex-mutants.json'));
  for (const m of mutants) runVariant(`mutant-${m.id}`, 'fixed', m);
}

if (args.includes('--coverage-per-run')) {
  // Coverage of the app classes by each run on its own, measured on the shipped app.
  const d = deployVariant('shipped');
  if (!d.ok) throw new Error('could not restore shipped app');
  const cov = {};
  for (const [runId, r] of Object.entries(compile)) {
    if (!r.deployed.length) continue;
    const t = runApexTests(r.deployed, { coverage: true });
    cov[runId] = { ms: t.ms, coverage: t.coverage.filter((c) => c.name.startsWith('Tf') && !c.name.startsWith('TfG_') && !c.name.startsWith('TfRef')) };
    console.log(`coverage ${runId}: ${JSON.stringify(cov[runId].coverage.map((c) => `${c.name} ${c.covered}/${c.lines}`))}`);
  }
  writeJson(path.join(ROOT, 'experiments', 'results', 'apex-coverage.json'), cov);
}

if (args.includes('--restore-shipped')) {
  const d = deployVariant('shipped');
  console.log(`restored shipped app: ${d.ok}, files ${d.changed.length}`);
}
