// Pre-commit privacy check: fails if tracked files or commit history contain org identifiers,
// Salesforce instance domains, or e-mail addresses other than placeholders.
// Extra private terms (names that must never appear, and must not be written into this repo
// either) are read from a git-ignored file: .privacy-denylist (one regex per line).
//   node framework/privacy-check.mjs
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { ROOT } from './lib/util.mjs';

const generic = [
  /\b00D[A-Za-z0-9]{12,15}\b/, // org ids
  /\b[a-z0-9-]+\.(my\.salesforce|lightning\.force|my\.site|sandbox\.my\.salesforce)\.com\b/i, // instance domains
  /[A-Za-z0-9._%+-]+@(?!example\.com|tf-test\.example\.com|users\.noreply\.github\.com|anthropic\.com)[A-Za-z0-9.-]+\.[a-z]{2,}/i // e-mails
];
const allow = [/<your-domain>/];
const denyFile = path.join(ROOT, '.privacy-denylist');
const extra = fs.existsSync(denyFile)
  ? fs.readFileSync(denyFile, 'utf8').split('\n').map((l) => l.trim()).filter((l) => l && !l.startsWith('#')).map((l) => new RegExp(l, 'i'))
  : [];
const patterns = [...generic, ...extra];

const git = (...a) => execFileSync('git', a, { cwd: ROOT, encoding: 'utf8', maxBuffer: 512 * 1024 * 1024 });
const hits = [];
const scan = (where, text) => {
  text.split('\n').forEach((line, i) => {
    if (allow.some((a) => a.test(line)) && !extra.some((p) => p.test(line))) return;
    for (const p of patterns) if (p.test(line)) hits.push(`${where}:${i + 1}: matches ${p}`);
  });
};
for (const f of git('ls-files').split('\n').filter(Boolean)) {
  if (f === 'package-lock.json') continue;
  const full = path.join(ROOT, f);
  if (fs.existsSync(full) && fs.statSync(full).size < 20 * 1024 * 1024) scan(f, fs.readFileSync(full, 'utf8'));
}
if (process.argv.includes('--history')) scan('git-history', git('log', '-p', '--all', '--', '.', ':(exclude)package-lock.json'));
if (!extra.length) console.warn('note: no .privacy-denylist found; only generic patterns checked');
if (hits.length) {
  console.error('PRIVACY CHECK FAILED\n' + hits.slice(0, 50).join('\n'));
  process.exit(1);
}
console.log(`privacy check OK (${patterns.length} patterns${process.argv.includes('--history') ? ', incl. history' : ''})`);
