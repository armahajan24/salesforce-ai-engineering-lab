'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const path = require('path');

const CLI = path.join(__dirname, '..', '..', 'plugins', 'sf-ai-toolkit', 'bin', 'flow-check.js');

function run(args) {
  try {
    const stdout = execFileSync('node', [CLI, ...args], { encoding: 'utf8' });
    return { code: 0, stdout };
  } catch (err) {
    return { code: err.status, stdout: err.stdout };
  }
}

test('exits 0 and reports clean for a good flow', () => {
  const { code, stdout } = run([path.join(__dirname, '..', 'fixtures', 'flow', 'good-flow.flow-meta.xml')]);
  assert.equal(code, 0);
  assert.match(stdout, /Score: 100\/100/);
});

test('exits 1 for a flow with a HIGH finding', () => {
  const { code } = run([path.join(__dirname, '..', 'fixtures', 'flow', 'dml-inside-loop.flow-meta.xml')]);
  assert.equal(code, 1);
});

test('a glob matching nothing exits 0 with a "nothing to check" message', () => {
  const { code, stdout } = run([path.join(__dirname, '..', 'fixtures', 'flow', 'does-not-exist-*.flow-meta.xml')]);
  assert.equal(code, 0);
  assert.match(stdout, /nothing to check/);
});

test('an explicit missing file (no wildcard) exits with an error', () => {
  const { code } = run([path.join(__dirname, '..', 'fixtures', 'flow', 'does-not-exist.flow-meta.xml')]);
  assert.notEqual(code, 0);
});

test('--json produces parseable output with scores', () => {
  const { stdout } = run([path.join(__dirname, '..', 'fixtures', 'flow', 'good-flow.flow-meta.xml'), '--json']);
  const parsed = JSON.parse(stdout);
  assert.equal(parsed[0].score, 100);
});
