#!/usr/bin/env node
'use strict';

/**
 * Redact identifying values from evidence files before they are committed to a
 * public repo: Salesforce record/org Ids, user names, emails, usernames, session
 * ids, home-directory paths. Structure and all measured numbers are kept.
 *
 *   node scripts/sanitize-evidence.js <file-or-dir> [...]      # rewrites in place
 *   node scripts/sanitize-evidence.js --check <file-or-dir>    # exit 1 if anything would change
 *
 * An optional local denylist (one term per line) adds extra terms, e.g. employer or
 * client names that must never appear in the repo. It is read from the path in
 * SFAI_PRIVACY_DENYLIST, else from the git-ignored `.privacy-denylist.txt`.
 * Never commit it; `.privacy-denylist.example.txt` shows the format.
 */

const fs = require('fs');
const path = require('path');
const os = require('os');

const ROOT = path.join(__dirname, '..');
const denyFile = process.env.SFAI_PRIVACY_DENYLIST || path.join(ROOT, '.privacy-denylist.txt');
const denylist = fs.existsSync(denyFile)
  ? fs.readFileSync(denyFile, 'utf8').split(/\r?\n/).map((s) => s.trim()).filter((s) => s && !s.startsWith('#'))
  : [];

const home = os.homedir();
const homeVariants = [home, home.replace(/\\/g, '/'), home.replace(/\\/g, '\\\\'), home.replace(/^([A-Za-z]):\\/, (m, d) => `/${d.toLowerCase()}/`).replace(/\\/g, '/')];
const user = path.basename(home);

// key prefixes of Ids that identify an org, a user or a specific deployment/session
const ID_RE = /\b(00D|005|0Af|00e|0PS|01p|01q|300|0Ho|707|7tf|0Xx|00G)[a-zA-Z0-9]{12}(?:[a-zA-Z0-9]{3})?\b/g;
const UUID_RE = /\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi;

function sanitize(text) {
  let t = text;
  for (const h of homeVariants) t = t.split(h).join('<HOME>');
  t = t.replace(/"(createdByName|lastModifiedByName|username|userName|ownerName|email)"\s*:\s*"[^"]*"/g, '"$1": "<REDACTED>"');
  t = t.replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, '<EMAIL>');
  t = t.replace(/https:\/\/[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)*\.(my\.)?salesforce\.com/g, 'https://<ORG>.my.salesforce.com');
  t = t.replace(ID_RE, (m, prefix) => `${prefix}<REDACTED>`);
  t = t.replace(/"session_id"\s*:\s*"[^"]*"/g, '"session_id": "<REDACTED>"');
  t = t.replace(/"uuid"\s*:\s*"[^"]*"/g, '"uuid": "<REDACTED>"');
  if (user && user.length > 2) t = t.replace(new RegExp(`\\b${user.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'gi'), '<USER>');
  for (const term of denylist) t = t.replace(new RegExp(term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi'), '<REDACTED>');
  return t;
}

function files(target, out = []) {
  const st = fs.statSync(target);
  if (st.isFile()) out.push(target);
  else for (const e of fs.readdirSync(target)) files(path.join(target, e), out);
  return out;
}

function main(argv) {
  const check = argv.includes('--check');
  const targets = argv.filter((a) => a !== '--check');
  if (!targets.length) {
    console.error('Usage: sanitize-evidence [--check] <file-or-dir...>');
    return 2;
  }
  let dirty = 0;
  for (const f of targets.flatMap((t) => files(t))) {
    if (!/\.(json|jsonl|txt|md|log|csv)$/i.test(f)) continue;
    const before = fs.readFileSync(f, 'utf8');
    const after = sanitize(before);
    if (after !== before) {
      dirty++;
      if (check) console.log(`needs sanitizing: ${path.relative(ROOT, f)}`);
      else fs.writeFileSync(f, after);
    }
  }
  if (!check) console.log(`sanitized ${dirty} file(s)`);
  return check && dirty ? 1 : 0;
}

if (require.main === module) process.exitCode = main(process.argv.slice(2));
module.exports = { sanitize };
