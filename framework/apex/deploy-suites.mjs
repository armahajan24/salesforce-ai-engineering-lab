// Deploys the prepared suites ($TF_WORK_DIR/suites) run by run. Classes that do not compile are
// removed one failure at a time and recorded, so one broken class never hides a whole run.
//   node framework/apex/deploy-suites.mjs
import fs from 'node:fs';
import path from 'node:path';
import { ROOT, WORK, readJson, writeJson } from '../lib/util.mjs';
import { deploy, writeProject } from '../lib/org.mjs';

const SUITES = path.join(WORK, 'suites');
const suites = readJson(path.join(SUITES, 'suites.json'));
const results = {};
const byRun = new Map();
for (const s of suites.filter((x) => x.deployed)) {
  if (!byRun.has(s.runId)) byRun.set(s.runId, []);
  byRun.get(s.runId).push(s.deployed);
}

for (const [runId, classes] of byRun) {
  let remaining = [...classes];
  const compileErrors = [];
  for (let attempt = 0; attempt < classes.length + 1 && remaining.length; attempt++) {
    const dir = path.join(WORK, 'deploy-suite', runId);
    fs.rmSync(dir, { recursive: true, force: true });
    writeProject(dir);
    const cdir = path.join(dir, 'force-app', 'main', 'default', 'classes');
    fs.mkdirSync(cdir, { recursive: true });
    for (const c of remaining) {
      for (const ext of ['.cls', '.cls-meta.xml']) fs.copyFileSync(path.join(SUITES, 'force-app', 'main', 'default', 'classes', c + ext), path.join(cdir, c + ext));
    }
    const r = deploy(dir, ['force-app']);
    if (r.ok) break;
    const failed = new Set(r.failures.map((f) => f.fullName).filter((n) => remaining.includes(n)));
    if (!failed.size) {
      compileErrors.push({ cls: '*', problem: r.message || 'deploy failed without component failures' });
      remaining = [];
      break;
    }
    for (const f of r.failures) if (failed.has(f.fullName)) compileErrors.push({ cls: f.fullName, problem: f.problem, line: f.line });
    remaining = remaining.filter((c) => !failed.has(c));
  }
  results[runId] = { classes, deployed: remaining, compileErrors };
  console.log(`${runId}: ${remaining.length}/${classes.length} classes compiled${compileErrors.length ? ' (' + compileErrors.length + ' errors)' : ''}`);
}
writeJson(path.join(ROOT, 'experiments', 'results', 'apex-compile.json'), results);
