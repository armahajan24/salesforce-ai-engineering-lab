'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { assertExact, PLUGIN, FIXTURES, read, expectedFrom } = require('../helpers');
const { analyzeLwcJs, RULES } = require(path.join(PLUGIN, 'lib', 'lwc-rules'));

const files = ['badPanel', 'goodPanel'].map((n) => path.join(FIXTURES, 'lwc', 'lwc', n, `${n}.js`));

for (const f of files) {
  test(`lwc fixture ${path.basename(f)}: findings exactly match seeded defects`, () => {
    const src = read(f);
    assertExact(analyzeLwcJs(src, f), src);
  });
}

test('every LWC rule is exercised', () => {
  const seen = new Set(files.flatMap((f) => [...expectedFrom(read(f))].map((e) => e.split('@')[0])));
  assert.deepEqual(Object.keys(RULES).filter((r) => !seen.has(r)), []);
});
