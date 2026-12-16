'use strict';

const fs = require('fs');
const path = require('path');
const assert = require('node:assert/strict');

/** Parse `expect: rule-a, rule-b` markers (optionally `rule@N`) into a Set of "rule@line". */
function expectedFrom(source) {
  const out = new Set();
  source.split(/\r?\n/).forEach((text, i) => {
    const m = text.match(/expect:\s*([a-z0-9\-@, ]+)/i);
    if (!m) return;
    for (const raw of m[1].replace(/\s*-+>?\s*$/, '').split(',').map((s) => s.trim()).filter(Boolean)) {
      const [rule, pinned] = raw.split('@');
      out.add(`${rule}@${pinned ? Number(pinned) : i + 1}`);
    }
  });
  return out;
}

function assertExact(findings, source) {
  const actual = new Set(findings.map((f) => `${f.rule}@${f.line}`));
  const expected = expectedFrom(source);
  const missing = [...expected].filter((e) => !actual.has(e));
  const extra = [...actual].filter((a) => !expected.has(a));
  assert.deepEqual({ missing, extra }, { missing: [], extra: [] });
}

const ROOT = path.join(__dirname, '..');
const PLUGIN = path.join(ROOT, 'plugins', 'sf-ai-toolkit');
const FIXTURES = path.join(__dirname, 'fixtures');
const read = (p) => fs.readFileSync(p, 'utf8');

module.exports = { expectedFrom, assertExact, ROOT, PLUGIN, FIXTURES, read };
