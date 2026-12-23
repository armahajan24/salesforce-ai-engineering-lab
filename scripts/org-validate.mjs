#!/usr/bin/env node
// Validates (default) or deploys the flagship app to one allow-listed dev org and runs only its tests.
//   node scripts/org-validate.mjs [--deploy] [--source <dir>] [--json] [--target-org LinkedinOrg]
import path from 'node:path';
import { LAB_ROOT } from '../packages/shared/src/config.mjs';
import { sfJson } from '../packages/shared/src/sf-cli.mjs';

export const TESTS = ['SrmResolutionServiceTest', 'SrmRequestControllerTest', 'SrmRequestIntakeFlowTest'];
const list = (x) => [].concat(x || []);

/** @returns {{ok, status, components, tests, failures, coverage, ms}} */
export function deployFlagship({ projectDir = path.join(LAB_ROOT, 'salesforce'), org = 'LinkedinOrg', deploy = false } = {}) {
  const r = sfJson(
    ['project', 'deploy', 'start', ...(deploy ? [] : ['--dry-run']), '--source-dir', 'force-app', '--target-org', org, '--test-level', 'RunSpecifiedTests', ...TESTS.flatMap((t) => ['--tests', t]), '--wait', '15'],
    { cwd: projectDir },
  );
  const res = r.result || {};
  const d = res.details || {};
  const t = d.runTestResult || {};
  return {
    ok: res.success === true,
    status: res.status || r.message || 'no result',
    checkOnly: !deploy,
    components: `${res.numberComponentsDeployed ?? 0}/${res.numberComponentsTotal ?? 0}`,
    tests: { run: res.numberTestsTotal ?? 0, passed: (res.numberTestsCompleted ?? 0), failed: res.numberTestErrors ?? 0 },
    failures: [
      ...list(d.componentFailures).map((f) => ({ component: f.fullName, line: f.lineNumber ?? null, message: f.problem })),
      ...list(t.failures).map((f) => ({ test: `${f.name}.${f.methodName}`, message: String(f.message).slice(0, 300) })),
    ],
    coverage: Object.fromEntries(list(t.codeCoverage).map((c) => [c.name, `${c.numLocations - c.numLocationsNotCovered}/${c.numLocations}`])),
    ms: r.ms,
  };
}

if (process.argv[1] && path.basename(process.argv[1]) === 'org-validate.mjs') {
  const at = process.argv.indexOf('--target-org');
  const out = deployFlagship({ deploy: process.argv.includes('--deploy'), org: at > 0 ? process.argv[at + 1] : undefined });
  console.log(JSON.stringify(out, null, 2));
  process.exitCode = out.ok ? 0 : 1;
}
