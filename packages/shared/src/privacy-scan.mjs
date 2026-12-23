// Privacy and secret scan for tracked files and, with --history, every commit.
// Terms that must never appear (and must not be written into this repo) come from a git-ignored
// `.privacy-denylist` (one regex per line), looked up from the scanned root upwards.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

export const PATTERNS = [
  { name: 'org id', re: /\b00D[A-Za-z0-9]{12}(?:[A-Za-z0-9]{3})?\b/ },
  { name: 'user or deployment id', re: /\b(?:005|0Af)(?=[A-Za-z0-9]*[A-Za-z])[A-Za-z0-9]{12}(?:[A-Za-z0-9]{3})?\b/ },
  { name: 'instance domain', re: /(?<![\w.*-])(?!(?:acme|example|your|my-?domain)[a-z0-9-]*\.|(?:develop|sandbox|scratch)\.my\.)[a-z0-9-]+(?:\.(?:develop|sandbox|scratch))?\.(?:my\.salesforce|lightning\.force|my\.site)\.com\b/i },
  { name: 'e-mail', re: /[A-Za-z0-9._%+-]+@(?!example\.(?:com|org|net)|tf-test\.example\.com|users\.noreply\.github\.com|anthropic\.com)[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[a-z]{2,}\b/i },
  { name: 'private key', re: /-----BEGIN (?:[A-Z ]+ )?PRIVATE KEY-----\s*$/ },
  { name: 'session id', re: /\b00D[A-Za-z0-9]{12,15}![A-Za-z0-9_.]{20,}/ },
  { name: 'api key', re: /\b(?:sk-ant-[A-Za-z0-9_-]{16,}|gh[pousr]_[A-Za-z0-9]{30,}|AKIA[0-9A-Z]{16})\b/ },
  { name: 'home directory', re: /[A-Za-z]:[\\/]+Users[\\/]+(?!<|you\b|name\b|USER)[A-Za-z0-9._-]+/i },
];
const SKIP_FILE = /(?:^|\/)package-lock\.json$/;
// Deliberate fakes in tests and docs. Keep this list short and specific.
const FAKES = [/<your-domain>/, /\bdevelop\.my\.salesforce\.com\.evil\.example\b/, /005000000000001/];

export function loadDenylist(root) {
  for (let dir = path.resolve(root); ; dir = path.dirname(dir)) {
    for (const name of ['.privacy-denylist', '.privacy-denylist.txt']) {
      const file = path.join(dir, name);
      if (fs.existsSync(file)) {
        return fs.readFileSync(file, 'utf8').split(/\r?\n/).map((l) => l.trim()).filter((l) => l && !l.startsWith('#')).map((l) => ({ name: 'private term', re: new RegExp(l, 'i') }));
      }
    }
    if (path.dirname(dir) === dir) return [];
  }
}

/** Findings never include the matched text, so a report cannot leak what it found. */
export function scanText(where, text, denylist = []) {
  const hits = [];
  text.split('\n').forEach((line, i) => {
    for (const p of denylist) if (p.re.test(line)) hits.push({ where, line: i + 1, kind: p.name });
    if (FAKES.some((f) => f.test(line))) return;
    for (const p of PATTERNS) if (p.re.test(line)) hits.push({ where, line: i + 1, kind: p.name });
  });
  return hits;
}

export function scanRepo(root, { history = false } = {}) {
  const git = (...a) => execFileSync('git', a, { cwd: root, encoding: 'utf8', maxBuffer: 1024 * 1024 * 1024 });
  const denylist = loadDenylist(root);
  const hits = [];
  const files = git('ls-files', '--cached', '--others', '--exclude-standard').split('\n').filter((f) => f && !SKIP_FILE.test(f));
  for (const f of files) {
    const full = path.join(root, f);
    if (fs.existsSync(full) && fs.statSync(full).size < 20 * 1024 * 1024) hits.push(...scanText(f, fs.readFileSync(full, 'utf8'), denylist));
  }
  let commits = 0;
  if (history) {
    commits = Number(git('rev-list', '--all', '--count').trim());
    let commit = '';
    let file = '';
    for (const line of git('log', '-p', '--all', '--format=commit %h%n%an <%ae>%n%B').split('\n')) {
      if (/^commit [0-9a-f]{7,}$/.test(line)) commit = line.slice(7);
      else if (line.startsWith('diff --git ')) file = line.replace(/^.* b\//, ''); // also set for deleted files, which have no `+++ b/`
      else if (!SKIP_FILE.test(file)) for (const h of scanText(`${commit}:${file}`, line, denylist)) hits.push({ ...h, line: null });
    }
  }
  return { hits, files: files.length, commits, denylistTerms: denylist.length };
}

export function runPrivacyCli({ root = process.cwd(), argv = [] } = {}) {
  const history = argv.includes('--history');
  const r = scanRepo(root, { history });
  if (!r.denylistTerms) console.warn('note: no .privacy-denylist found; only generic patterns checked');
  if (r.hits.length) {
    const unique = [...new Set(r.hits.map((h) => `${h.where}${h.line ? ':' + h.line : ''}  ${h.kind}`))];
    console.error(`PRIVACY CHECK FAILED (${unique.length})\n${unique.slice(0, 60).join('\n')}`);
    return 1;
  }
  console.log(`privacy check OK: ${r.files} files${history ? `, ${r.commits} commits` : ''}, ${PATTERNS.length} patterns, ${r.denylistTerms} private terms`);
  return 0;
}
