#!/usr/bin/env node
'use strict';

/**
 * Deterministic scoring for benchmark runs. No LLM judges anything.
 *
 *   node benchmarks/score.js                          # static scoring only (analyzer, files)
 *   node benchmarks/score.js --org LinkedinOrg        # + check-only deploy with hidden acceptance tests
 *   node benchmarks/score.js --reference --org LinkedinOrg   # sanity-check hidden tests on reference/starter code
 *
 * Per run:
 *   files      - did the run produce the class/trigger the task names, with -meta.xml files?
 *   analyzer   - sf-ai-toolkit findings on produced Apex (HIGH / MEDIUM / LOW counts + rule ids)
 *   org (opt.) - `sf project deploy validate` (check-only: nothing is saved in the org) with
 *                RunSpecifiedTests = hidden acceptance test + the run's own test classes:
 *                compiled?, hidden acceptance tests passed?, own tests passed?, coverage.
 *
 * The org is restricted to benchmarks/.sfai.json allowedOrgs and every command is passed
 * through the toolkit's own org-guard policy before it runs.
 */

const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
const { scanPaths } = require(path.join(ROOT, 'plugins', 'sf-ai-toolkit', 'lib', 'scan'));
const { evaluate } = require(path.join(ROOT, 'plugins', 'sf-ai-toolkit', 'lib', 'org-guard'));
const { loadToolkitConfig } = require(path.join(ROOT, 'plugins', 'sf-ai-toolkit', 'lib', 'config'));
const { sanitize } = require(path.join(ROOT, 'scripts', 'sanitize-evidence'));

const RESULTS = path.join(__dirname, 'results');
const TASKS_DIR = path.join(__dirname, 'tasks');
const WORK = path.join(os.tmpdir(), 'sfai-bench-score');

function arg(name, def) {
  const i = process.argv.indexOf(`--${name}`);
  return i === -1 ? def : process.argv[i + 1];
}
const ORG = arg('org', null);
const REFERENCE = process.argv.includes('--reference');
const ONLY = arg('only', null);

const REQUIRED = {
  T1: ['triggers/TkOpportunityTrigger.trigger'],
  T2: ['classes/TkContactSearchController.cls'],
  T3: ['classes/TkCaseEscalationService.cls']
};

function walk(dir, out = []) {
  if (!fs.existsSync(dir)) return out;
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, out);
    else out.push(p);
  }
  return out;
}
const arr = (x) => (x == null ? [] : Array.isArray(x) ? x : [x]);

function taskDir(taskKey) {
  return path.join(TASKS_DIR, fs.readdirSync(TASKS_DIR).find((t) => t.startsWith(taskKey)));
}

/** Flatten produced files to {classes/X.cls, triggers/Y.trigger, ...}. */
function apexFiles(srcRoot) {
  const out = {};
  for (const f of walk(srcRoot)) {
    const name = path.basename(f);
    if (/\.(cls|trigger)(-meta\.xml)?$/.test(name)) {
      const folder = /\.trigger/.test(name) ? 'triggers' : 'classes';
      out[`${folder}/${name}`] = f;
    }
  }
  return out;
}

function staticScore(taskKey, files) {
  const keys = Object.keys(files);
  const required = REQUIRED[taskKey].map((r) => ({ file: r, present: keys.includes(r), meta: keys.includes(r + '-meta.xml') }));
  const missingMeta = keys.filter((k) => /\.(cls|trigger)$/.test(k) && !keys.includes(k + '-meta.xml'));
  const findings = scanPaths(keys.filter((k) => /\.(cls|trigger)$/.test(k)).map((k) => files[k])).flatMap((r) => r.findings);
  const count = (sev) => findings.filter((f) => f.severity === sev).length;
  const testClasses = keys.filter((k) => k.endsWith('.cls') && /@isTest/i.test(fs.readFileSync(files[k], 'utf8'))).map((k) => path.basename(k, '.cls'));
  return {
    required, missingMeta, testClasses,
    analyzer: { HIGH: count('HIGH') + count('CRITICAL'), MEDIUM: count('MEDIUM'), LOW: count('LOW'), rules: [...new Set(findings.filter((f) => f.severity !== 'LOW' && f.severity !== 'INFO').map((f) => f.rule))].sort() }
  };
}

function orgValidate(runId, taskKey, files, testClasses) {
  const ws = path.join(WORK, runId);
  fs.rmSync(ws, { recursive: true, force: true });
  const base = path.join(ws, 'force-app', 'main', 'default');
  for (const [rel, src] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(base, rel)), { recursive: true });
    fs.copyFileSync(src, path.join(base, rel));
  }
  const hiddenDir = path.join(taskDir(taskKey), 'hidden');
  const hidden = [];
  for (const f of fs.readdirSync(hiddenDir)) {
    fs.mkdirSync(path.join(base, 'classes'), { recursive: true });
    fs.copyFileSync(path.join(hiddenDir, f), path.join(base, 'classes', f));
    if (f.endsWith('.cls')) hidden.push(path.basename(f, '.cls'));
  }
  fs.copyFileSync(path.join(__dirname, 'template', 'sfdx-project.json'), path.join(ws, 'sfdx-project.json'));
  const tests = [...new Set([...hidden, ...testClasses])];
  const args = ['project', 'deploy', 'validate', '--source-dir', 'force-app', '--test-level', 'RunSpecifiedTests',
    ...tests.flatMap((t) => ['--tests', t]), '--target-org', ORG, '--wait', '30', '--json'];
  const { config } = loadToolkitConfig(__dirname);
  const verdict = evaluate(`sf ${args.join(' ')}`, config);
  if (!verdict.allow) throw new Error(`org-guard refused: ${verdict.reasons.join('; ')}`);
  const r = spawnSync('sf', args, { cwd: ws, encoding: 'utf8', shell: process.platform === 'win32', maxBuffer: 64 * 1024 * 1024 });
  let json;
  try {
    json = JSON.parse(r.stdout);
  } catch {
    return { error: 'unparseable sf output', stdout: (r.stdout || '').slice(0, 500), stderr: (r.stderr || '').slice(0, 500) };
  }
  // On a FAILED validation `sf ... --json` returns only {name, message, data:{deployId}}.
  // Fetch the full result (per-test successes/failures, coverage) with `deploy report`.
  const deployId = json.data && json.data.deployId;
  if (deployId && !(json.result && json.result.details)) {
    const reportArgs = ['project', 'deploy', 'report', '--job-id', deployId, '--target-org', ORG, '--json'];
    if (!evaluate(`sf ${reportArgs.join(' ')}`, loadToolkitConfig(__dirname).config).allow) throw new Error('org-guard refused report');
    const rr = spawnSync('sf', reportArgs, { cwd: ws, encoding: 'utf8', shell: process.platform === 'win32', maxBuffer: 64 * 1024 * 1024 });
    try {
      const rep = JSON.parse(rr.stdout);
      if (rep.result) json = { ...json, result: rep.result, reportFetched: true };
    } catch {
      /* keep the message-only result; the regex fallback below still extracts test names */
    }
  }
  fs.mkdirSync(path.join(RESULTS, 'validate'), { recursive: true });
  fs.writeFileSync(path.join(RESULTS, 'validate', `${runId}.json`), sanitize(JSON.stringify(json, null, 2)));
  // `sf` exits 1 even on success on some setups, so read the JSON, never the exit code.
  const res = json.result || (json.data && json.data.result) || json.data || {};
  const details = res.details || {};
  const compErr = arr(details.componentFailures).map((c) => `${c.fullName}: ${c.problem}`);
  const rtr = details.runTestResult || {};
  const successes = arr(rtr.successes).map((s) => `${s.name}.${s.methodName}`);
  let failures = arr(rtr.failures).map((f) => `${f.name}.${f.methodName}: ${(f.message || '').slice(0, 200)}`);
  if (!failures.length && json.message) {
    // fallback: "Class.method - System.Exception: msg" entries in the CLI error message
    failures = [...json.message.matchAll(/(\w+)\.(\w+) - ([^,\n]+)/g)].map((m) => `${m[1]}.${m[2]}: ${m[3].slice(0, 200)}`);
  }
  const hiddenPassed = successes.filter((s) => hidden.some((h) => s.startsWith(h + '.'))).length;
  const hiddenFailed = failures.filter((s) => hidden.some((h) => s.startsWith(h + '.'))).length;
  const coverage = arr(rtr.codeCoverage).map((c) => ({
    name: c.name, pct: Number(c.numLocations) ? Math.round(100 * (1 - Number(c.numLocationsNotCovered) / Number(c.numLocations))) : null
  }));
  return {
    validated: res.success === true || res.status === 'Succeeded',
    compiled: compErr.length === 0 && !/CompileError|compil/i.test(json.message || ''),
    compileErrors: compErr.slice(0, 10),
    hidden: { passed: hiddenPassed, failed: hiddenFailed, allPass: hiddenFailed === 0 && hiddenPassed > 0 },
    ownTests: {
      passed: successes.length - hiddenPassed,
      failed: failures.length - hiddenFailed
    },
    failures: failures.slice(0, 10),
    coverage,
    message: (json.message || '').slice(0, 600)
  };
}

function scoreOne(runId, taskKey, srcRoot) {
  const files = apexFiles(srcRoot);
  const s = staticScore(taskKey, files);
  const out = { runId, task: taskKey, ...s };
  if (ORG) {
    process.stdout.write(`validate ${runId} ... `);
    out.org = orgValidate(runId, taskKey, files, s.testClasses);
    console.log(out.org.error ? `error: ${out.org.error}` : `compiled=${out.org.compiled} hidden=${out.org.hidden.passed}/${out.org.hidden.passed + out.org.hidden.failed} own=${out.org.ownTests.passed}/${out.org.ownTests.passed + out.org.ownTests.failed}`);
  }
  return out;
}

function main() {
  if (ORG) {
    const { config } = loadToolkitConfig(__dirname);
    if (!config.allowedOrgs.map((o) => o.toLowerCase()).includes(ORG.toLowerCase())) {
      console.error(`Refusing --org ${ORG}: not in benchmarks/.sfai.json allowedOrgs.`);
      process.exit(2);
    }
  }
  const scores = [];
  if (REFERENCE) {
    for (const key of ['T1', 'T2', 'T3']) {
      scores.push({ kind: 'reference', ...scoreOne(`reference_${key}`, key, path.join(taskDir(key), 'reference')) });
    }
    scores.push({ kind: 'starter', ...scoreOne('starter_T3', 'T3', path.join(taskDir('T3'), 'starter')) });
    fs.writeFileSync(path.join(RESULTS, 'reference-scores.json'), JSON.stringify(scores, null, 2));
    return;
  }
  const runsDir = path.join(RESULTS, 'runs');
  const prior = fs.existsSync(path.join(RESULTS, 'scores.json')) ? JSON.parse(fs.readFileSync(path.join(RESULTS, 'scores.json'), 'utf8')) : [];
  for (const f of fs.readdirSync(runsDir).filter((x) => x.endsWith('.json')).sort()) {
    const run = JSON.parse(fs.readFileSync(path.join(runsDir, f), 'utf8'));
    if (ONLY && !run.runId.includes(ONLY)) continue;
    const existing = prior.find((p) => p.runId === run.runId);
    if (existing && (!ORG || existing.org) && !process.argv.includes('--force')) {
      scores.push(existing);
      continue;
    }
    const s = scoreOne(run.runId, run.task.split('-')[0], path.join(RESULTS, 'outputs', run.runId));
    scores.push({
      arm: run.arm, rep: run.rep, model: run.model, is_error: run.is_error,
      cost_usd: run.total_cost_usd, duration_ms: run.duration_ms, num_turns: run.num_turns,
      input_tokens: run.usage && run.usage.input_tokens, output_tokens: run.usage && run.usage.output_tokens,
      cache_read_tokens: run.usage && run.usage.cache_read_input_tokens, cache_creation_tokens: run.usage && run.usage.cache_creation_input_tokens,
      skills_invoked: run.skillsInvoked, toolkit_hook_events: run.toolkitHookEvents,
      ...s
    });
  }
  fs.writeFileSync(path.join(RESULTS, 'scores.json'), JSON.stringify(scores, null, 2));
  console.log(`scored ${scores.length} run(s) -> benchmarks/results/scores.json`);
}

main();
