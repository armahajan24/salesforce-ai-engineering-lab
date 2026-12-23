'use strict';

/** End-to-end: spawn the real hook scripts with a Claude Code-shaped stdin payload. */
const test = require('node:test');
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { PLUGIN, FIXTURES } = require('../helpers');

function runHook(script, payload, raw) {
  const r = spawnSync(process.execPath, [path.join(PLUGIN, 'hooks', script)], {
    input: raw != null ? raw : JSON.stringify(payload),
    encoding: 'utf8',
    timeout: 15000
  });
  return { code: r.status, stderr: r.stderr, stdout: r.stdout };
}

const GUARD_CWD = path.join(FIXTURES, 'guard', 'nested', 'dir');

test('org-guard hook exits 2 and explains when the org is not allowlisted (config found by walking up)', () => {
  const r = runHook('org-guard.js', {
    hook_event_name: 'PreToolUse', tool_name: 'Bash', cwd: GUARD_CWD,
    tool_input: { command: 'sf project deploy start -d force-app --target-org ClientProd' }
  });
  assert.equal(r.code, 2);
  assert.match(r.stderr, /not in the project allowlist/);
});

test('org-guard hook exits 0 for an allowlisted org', () => {
  const r = runHook('org-guard.js', {
    hook_event_name: 'PreToolUse', tool_name: 'Bash', cwd: GUARD_CWD,
    tool_input: { command: 'sf project deploy validate -d force-app --target-org DevSandboxOrg' }
  });
  assert.equal(r.code, 0, r.stderr);
});

test('org-guard hook blocks sf commands when .sfai.json cannot be used, and nothing else', () => {
  for (const content of ['{ not json', '{"allowedOrgs":"DevSandboxOrg"}']) {
    const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'guard-'));
    fs.writeFileSync(path.join(cwd, '.sfai.json'), content);
    const run = (command) => runHook('org-guard.js', { tool_name: 'Bash', cwd, tool_input: { command } }).code;
    assert.equal(run('sf data query -q x -o AnyOrg'), 2, content);
    assert.equal(run('npm test'), 0);
    fs.rmSync(cwd, { recursive: true });
  }
});

test('org-guard hook fails open on malformed stdin', () => {
  assert.equal(runHook('org-guard.js', null, 'not json').code, 0);
});

test('post-edit hook feeds HIGH findings back (exit 2) for a defective Apex class', () => {
  const r = runHook('post-edit-scan.js', {
    hook_event_name: 'PostToolUse', tool_name: 'Write', cwd: FIXTURES,
    tool_input: { file_path: path.join(FIXTURES, 'apex', 'BadAccountService.cls') }
  });
  assert.equal(r.code, 2);
  assert.match(r.stderr, /soql-in-loop/);
  assert.match(r.stderr, /dml-in-loop/);
  assert.doesNotMatch(r.stderr, /dml-missing-user-mode/, 'LOW findings stay below the MEDIUM feedback threshold');
});

test('post-edit hook resolves a relative file_path against cwd (Edit tool)', () => {
  const r = runHook('post-edit-scan.js', {
    hook_event_name: 'PostToolUse', tool_name: 'Edit', cwd: FIXTURES,
    tool_input: { file_path: path.join('flow', 'dml-inside-loop.flow-meta.xml'), old_string: 'a', new_string: 'b' }
  });
  assert.equal(r.code, 2);
  assert.match(r.stderr, /dml-inside-loop/);
});

test('post-edit hook is silent for a clean class, a non-Salesforce file, a missing file and bad stdin', () => {
  const ok = (p) => runHook('post-edit-scan.js', { tool_name: 'Write', cwd: FIXTURES, tool_input: { file_path: p } }).code;
  assert.equal(ok(path.join(FIXTURES, 'apex', 'GoodAccountService.cls')), 0);
  assert.equal(ok(path.join(FIXTURES, '..', 'helpers.js')), 0);
  assert.equal(ok(path.join(FIXTURES, 'apex', 'DoesNotExist.cls')), 0);
  assert.equal(runHook('post-edit-scan.js', null, '{oops').code, 0);
});

test('post-edit hook reports LWC and permission-set findings', () => {
  const lwc = runHook('post-edit-scan.js', { tool_name: 'Write', cwd: FIXTURES, tool_input: { file_path: path.join(FIXTURES, 'lwc', 'lwc', 'badPanel', 'badPanel.js') } });
  assert.equal(lwc.code, 2);
  assert.match(lwc.stderr, /lwc-unsafe-html/);
  const perm = runHook('post-edit-scan.js', { tool_name: 'Write', cwd: FIXTURES, tool_input: { file_path: path.join(FIXTURES, 'metadata', 'TK_Risky.permissionset-meta.xml') } });
  assert.equal(perm.code, 2);
  assert.match(perm.stderr, /ModifyAllData/);
});
