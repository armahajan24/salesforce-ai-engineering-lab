'use strict';

/**
 * Fixture-driven regression tests for the Apex analyzer.
 * Each fixture marks its seeded defects inline: `// expect: rule-a, rule-b`
 * on the offending line (or `rule@N` to pin a different line). The test asserts
 * the analyzer's (rule, line) set EQUALS the expected set: a missed defect and
 * a false positive both fail the build.
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { analyzeApex, RULES, looksLikeSalesforceId } = require('../../plugins/sf-ai-toolkit/lib/apex-rules');

const DIR = path.join(__dirname, '..', 'fixtures', 'apex');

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

const files = fs.readdirSync(DIR).filter((f) => /\.(cls|trigger)$/.test(f));

for (const file of files) {
  test(`apex fixture ${file}: findings exactly match seeded defects`, () => {
    const source = fs.readFileSync(path.join(DIR, file), 'utf8');
    const actual = new Set(analyzeApex(source, file).map((f) => `${f.rule}@${f.line}`));
    const expected = expectedFrom(source);
    const missing = [...expected].filter((e) => !actual.has(e));
    const extra = [...actual].filter((a) => !expected.has(a));
    assert.deepEqual({ missing, extra }, { missing: [], extra: [] });
  });
}

test('every Apex rule is exercised by at least one fixture', () => {
  const seen = new Set();
  for (const file of files) {
    const source = fs.readFileSync(path.join(DIR, file), 'utf8');
    for (const e of expectedFrom(source)) seen.add(e.split('@')[0]);
  }
  const unexercised = Object.keys(RULES).filter((r) => !seen.has(r));
  assert.deepEqual(unexercised, []);
});

test('CRLF sources produce the same findings as LF sources', () => {
  const source = fs.readFileSync(path.join(DIR, 'BadAccountService.cls'), 'utf8').replace(/\r\n/g, '\n');
  const lf = analyzeApex(source, 'X.cls').map((f) => `${f.rule}@${f.line}`);
  const crlf = analyzeApex(source.replace(/\n/g, '\r\n'), 'X.cls').map((f) => `${f.rule}@${f.line}`);
  assert.deepEqual(crlf, lf);
});

test('Salesforce Id heuristic', () => {
  assert.ok(looksLikeSalesforceId('001000000000001AAA'));
  assert.ok(looksLikeSalesforceId('0015g00000AbCdE'));
  assert.ok(!looksLikeSalesforceId('Closed_Won_Stage'));
  assert.ok(!looksLikeSalesforceId('AbCdEfGhIjKlMnO'));
  assert.ok(!looksLikeSalesforceId('short'));
});

test('analyzer is fast enough to run in a hook (< 50 ms for a 2,000-line class)', () => {
  const body = fs.readFileSync(path.join(DIR, 'BadAccountService.cls'), 'utf8');
  const big = Array.from({ length: 60 }, (_, i) => body.replace(/BadAccountService/g, 'C' + i)).join('\n');
  // Best of five: one cold run on a busy machine measures the machine, not the analyzer.
  const runs = Array.from({ length: 5 }, () => {
    const t0 = process.hrtime.bigint();
    analyzeApex(big, 'Big.cls');
    return Number(process.hrtime.bigint() - t0) / 1e6;
  });
  const ms = Math.min(...runs);
  assert.ok(ms < 50, `took ${ms.toFixed(1)} ms`);
});
