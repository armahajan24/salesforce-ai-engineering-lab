import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';

const run = (input, env = {}) =>
  spawnSync(process.execPath, ['.claude/hooks/readonly-guard.mjs'], {
    input: typeof input === 'string' ? input : JSON.stringify(input),
    encoding: 'utf8',
    env: { ...process.env, ADVISOR_APPROVED_ORGS: 'ApprovedOrg', ...env },
  });

test('hook exits 0 for read-only sf commands', () => {
  const r = run({ tool_name: 'Bash', tool_input: { command: 'sf org list metadata --metadata-type Flow --target-org ApprovedOrg' } });
  assert.equal(r.status, 0, r.stderr);
});

test('hook exits 2 and explains for deploys', () => {
  const r = run({ tool_name: 'Bash', tool_input: { command: 'sf project deploy start --target-org ApprovedOrg' } });
  assert.equal(r.status, 2);
  assert.match(r.stderr, /read-only org policy/);
});

test('hook ignores non-Bash tools and non-sf commands', () => {
  assert.equal(run({ tool_name: 'Read', tool_input: { file_path: 'x' } }).status, 0);
  assert.equal(run({ tool_name: 'Bash', tool_input: { command: 'npm test' } }).status, 0);
});

test('hook blocks on unparseable input', () => {
  assert.equal(run('not json').status, 2);
});
