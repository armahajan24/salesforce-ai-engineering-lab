'use strict';

/**
 * Public-repo hygiene: no org/user Ids, org URLs, personal emails, home paths, or
 * (if a local denylist exists: SFAI_PRIVACY_DENYLIST or the git-ignored .privacy-denylist.txt) employer/client terms.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const os = require('os');
const { ROOT } = require('../helpers');

const SKIP = new Set(['.git', 'node_modules', 'work']);
function walk(dir, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (SKIP.has(e.name) || e.name === '.privacy-denylist.txt') continue;
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, out);
    else if (/\.(md|js|json|jsonl|cls|trigger|xml|txt|html|yaml|yml|csv|sh|ps1)$/i.test(e.name)) out.push(p);
  }
  return out;
}
const files = walk(ROOT);
const rel = (f) => path.relative(ROOT, f).replace(/\\/g, '/');
const self = rel(__filename);

function offenders(re, allow = () => false) {
  const hits = [];
  for (const f of files) {
    if (rel(f) === self || rel(f) === 'scripts/sanitize-evidence.js') continue;
    const lines = fs.readFileSync(f, 'utf8').split(/\r?\n/);
    lines.forEach((l, i) => {
      for (const m of l.matchAll(re)) if (!allow(m[0], rel(f))) hits.push(`${rel(f)}:${i + 1}: ${m[0]}`);
    });
  }
  return hits;
}

test('no unredacted org / user / deployment Ids', () => {
  assert.deepEqual(offenders(/\b(00D|005|0Af)[a-zA-Z0-9]{12}(?:[a-zA-Z0-9]{3})?\b/g, (m) => /^005000000000001/.test(m)), []);
});

test('no personal emails (only noreply / example domains)', () => {
  assert.deepEqual(offenders(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, (m) => /noreply|example\.(com|org)|users\.noreply\.github\.com/i.test(m)), []);
});

test('no org-specific My Domain URLs or home-directory paths', () => {
  assert.deepEqual(offenders(/https:\/\/(?!<ORG>)[A-Za-z0-9-]+\.my\.salesforce\.com/g), []);
  const home = os.homedir();
  assert.deepEqual(offenders(new RegExp(home.replace(/[\\^$.*+?()[\]{}|]/g, '\\$&').replace(/\\\\/g, '[\\\\/]'), 'gi')), []);
});

test('no terms from the local privacy denylist', (t) => {
  const deny = process.env.SFAI_PRIVACY_DENYLIST || path.join(ROOT, '.privacy-denylist.txt');
  if (!fs.existsSync(deny)) return t.skip('no local denylist (SFAI_PRIVACY_DENYLIST or .privacy-denylist.txt)');
  const terms = fs.readFileSync(deny, 'utf8').split(/\r?\n/).map((s) => s.trim()).filter((s) => s && !s.startsWith('#'));
  const re = new RegExp(`\\b(${terms.map((s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})\\b`, 'gi');
  assert.deepEqual(offenders(re), []);
});
