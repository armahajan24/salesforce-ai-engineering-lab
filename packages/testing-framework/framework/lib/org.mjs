// Thin wrappers around sf CLI for deploys and Apex test runs against the one allowed org.
import fs from 'node:fs';
import path from 'node:path';
import { sfJson, TARGET_ORG } from './util.mjs';

if (TARGET_ORG !== 'LinkedinOrg' && !process.env.TF_ALLOW_OTHER_ORG) {
  throw new Error(`Refusing to use org alias ${TARGET_ORG}. Set TF_ALLOW_OTHER_ORG=1 only for your own disposable org.`);
}

export function deploy(projectDir, sourceDirs, { dryRun = false } = {}) {
  const args = ['project', 'deploy', 'start', '--target-org', TARGET_ORG, '--wait', '30', '--ignore-conflicts'];
  for (const s of sourceDirs) args.push('--source-dir', s);
  if (dryRun) args.push('--dry-run');
  const j = sfJson(args, { cwd: projectDir });
  const details = (j.result && j.result.details) || (j.data && j.data.details) || {};
  let failures = details.componentFailures || [];
  if (!Array.isArray(failures)) failures = [failures];
  return {
    ok: j.status === 0 && (!j.result || j.result.status === 'Succeeded'),
    ms: j.ms,
    message: j.message,
    failures: failures.map((f) => ({ fullName: f.fullName, type: f.componentType, problem: f.problem, line: f.lineNumber }))
  };
}

export function runApexTests(classNames, { coverage = false } = {}) {
  const args = ['apex', 'run', 'test', '--target-org', TARGET_ORG, '--wait', '180', '--result-format', 'json', '--test-level', 'RunSpecifiedTests'];
  for (const c of classNames) args.push('--class-names', c);
  if (coverage) args.push('--code-coverage');
  const j = sfJson(args);
  const r = j.result || j.data || {};
  const tests = (r.tests || []).map((t) => ({
    cls: t.ApexClass ? t.ApexClass.Name : t.FullName.split('.')[0],
    method: t.MethodName,
    outcome: t.Outcome,
    message: (t.Message || '').slice(0, 400),
    ms: t.RunTime
  }));
  const cov = (r.coverage && r.coverage.coverage) || [];
  return {
    ok: tests.length > 0,
    ms: j.ms,
    summary: r.summary ? { outcome: r.summary.outcome, passing: r.summary.passing, failing: r.summary.failing, testRunId: r.summary.testRunId } : null,
    message: tests.length ? undefined : j.message,
    tests,
    coverage: cov.map((c) => ({ name: c.name, covered: c.totalCovered, lines: c.totalLines }))
  };
}

export function writeProject(dir) {
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(
    path.join(dir, 'sfdx-project.json'),
    JSON.stringify({ packageDirectories: [{ path: 'force-app', default: true }], sourceApiVersion: '64.0' }, null, 2)
  );
}
