// Collects Apex test classes produced by each run, gives them run-unique names so every
// run can live in the org side by side, and writes a deployable SFDX project to $TF_WORK_DIR/suites.
//
//   node framework/apex/prepare-suites.mjs [--runs A1,B2] [--include-reference]
//
// Output: $TF_WORK_DIR/suites/ (sfdx project) and $TF_WORK_DIR/suites/suites.json
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { ROOT, WORK, listFiles, writeJson } from '../lib/util.mjs';
import { APP_DIR } from '../lib/variants.mjs';

const RUNS_DIR = path.join(ROOT, 'experiments', 'runs');
const OUT = path.join(WORK, 'suites');
const CLASSES_OUT = path.join(OUT, 'force-app', 'main', 'default', 'classes');
const API = '64.0';

const args = process.argv.slice(2);
const only = args.includes('--runs') ? args[args.indexOf('--runs') + 1].split(',') : null;
const includeRef = args.includes('--include-reference');

const appClasses = new Set(
  listFiles(path.join(APP_DIR, 'force-app', 'main', 'default', 'classes'))
    .filter((f) => f.endsWith('.cls'))
    .map((f) => f.replace(/\.cls$/, ''))
);

export function deployedName(runId, original) {
  const prefix = `TfG_${runId}_`;
  let name = prefix + original;
  if (name.length > 40) {
    const h = crypto.createHash('sha1').update(original).digest('hex').slice(0, 4);
    name = (prefix + original).slice(0, 35) + '_' + h;
  }
  return name;
}

const metaXml = `<?xml version="1.0" encoding="UTF-8"?>
<ApexClass xmlns="http://soap.sforce.com/2006/04/metadata">
    <apiVersion>${API}</apiVersion>
    <status>Active</status>
</ApexClass>
`;

function collect(runId, classesDir, rename) {
  const entries = [];
  const files = listFiles(classesDir).filter((f) => f.endsWith('.cls') && !f.includes('/'));
  const names = files.map((f) => f.replace(/\.cls$/, ''));
  for (const name of names) {
    let src = fs.readFileSync(path.join(classesDir, name + '.cls'), 'utf8');
    if (appClasses.has(name)) {
      entries.push({ runId, original: name, deployed: null, excluded: 'overwrites an app class' });
      continue;
    }
    let target = name;
    if (rename) {
      for (const other of names) {
        if (appClasses.has(other)) continue;
        src = src.replace(new RegExp(`\\b${other}\\b`, 'g'), deployedName(runId, other));
      }
      target = deployedName(runId, name);
    }
    fs.writeFileSync(path.join(CLASSES_OUT, target + '.cls'), src);
    fs.writeFileSync(path.join(CLASSES_OUT, target + '.cls-meta.xml'), metaXml);
    entries.push({ runId, original: name, deployed: target, isTest: /@istest/i.test(src), lines: src.split('\n').length });
  }
  return entries;
}

fs.rmSync(OUT, { recursive: true, force: true });
fs.mkdirSync(CLASSES_OUT, { recursive: true });
fs.writeFileSync(
  path.join(OUT, 'sfdx-project.json'),
  JSON.stringify({ packageDirectories: [{ path: 'force-app', default: true }], sourceApiVersion: API }, null, 2)
);

const suites = [];
if (includeRef) {
  suites.push(...collect('REF', path.join(ROOT, 'reference-tests', 'force-app', 'main', 'default', 'classes'), false));
}
if (fs.existsSync(RUNS_DIR)) {
  for (const runId of fs.readdirSync(RUNS_DIR).sort()) {
    if (only && !only.includes(runId)) continue;
    const dir = path.join(RUNS_DIR, runId, 'generated', 'force-app', 'main', 'default', 'classes');
    if (fs.existsSync(dir)) suites.push(...collect(runId, dir, true));
  }
}
writeJson(path.join(OUT, 'suites.json'), suites);
console.log(`prepared ${suites.filter((s) => s.deployed).length} classes from ${new Set(suites.map((s) => s.runId)).size} runs -> ${OUT}`);
