'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const fs = require('fs');
const { assertExact, PLUGIN, FIXTURES, read, expectedFrom } = require('../helpers');
const { analyzePermissions, RULES } = require(path.join(PLUGIN, 'lib', 'metadata-rules'));

const dir = path.join(FIXTURES, 'metadata');
const files = fs.readdirSync(dir).map((f) => path.join(dir, f));

for (const f of files) {
  test(`permission fixture ${path.basename(f)}: findings exactly match`, () => {
    const src = read(f);
    assertExact(analyzePermissions(src, f), src);
  });
}

test('ModifyAllData is CRITICAL, disabled ViewAllData is ignored', () => {
  const findings = analyzePermissions(read(path.join(dir, 'TK_Risky.permissionset-meta.xml')));
  const sys = findings.filter((f) => f.rule === 'perm-system-critical');
  assert.equal(sys.length, 1);
  assert.equal(sys[0].severity, 'CRITICAL');
  assert.match(sys[0].message, /ModifyAllData/);
});

test('every permission rule is exercised', () => {
  const seen = new Set(files.flatMap((f) => [...expectedFrom(read(f))].map((e) => e.split('@')[0])));
  assert.deepEqual(Object.keys(RULES).filter((r) => !seen.has(r)), []);
});
