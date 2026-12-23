// Read-only access policy for Salesforce CLI commands.
//
// One module, two enforcement points:
//   1. src/lib/sf.mjs refuses to spawn `sf` unless the command passes this policy.
//   2. .claude/hooks/readonly-guard.mjs runs it as a Claude Code PreToolUse hook,
//      so an interactive Claude session cannot run a write command either.
//
// The policy is an allowlist, not a denylist: anything not listed is refused.

import fs from 'node:fs';
import path from 'node:path';

/** sf subcommands that only read from an org (or only read local config). */
export const READ_ONLY_COMMANDS = [
  { cmd: ['org', 'list', 'metadata'], needsOrg: true },
  { cmd: ['org', 'list', 'metadata-types'], needsOrg: true },
  { cmd: ['project', 'retrieve', 'start'], needsOrg: true },
  { cmd: ['project', 'retrieve', 'preview'], needsOrg: true },
  { cmd: ['sobject', 'describe'], needsOrg: true },
  { cmd: ['sobject', 'list'], needsOrg: true },
  { cmd: ['data', 'query'], needsOrg: true, soqlOnly: true },
  { cmd: ['--version'], needsOrg: false },
  { cmd: ['version'], needsOrg: false },
  { cmd: ['help'], needsOrg: false },
];

/** Flags that would point a command at something other than the approved org. */
const FORBIDDEN_FLAGS = ['--target-dev-hub', '-v', '--set-default', '--set-default-dev-hub'];

const ORG_FLAGS = ['--target-org', '-o'];

/**
 * Reads the approved org aliases. Order: ADVISOR_APPROVED_ORGS (comma list),
 * then config/approved-orgs.json (gitignored). No list means no org access.
 */
export function loadApprovedOrgs(repoRoot = process.cwd()) {
  const fromEnv = (process.env.ADVISOR_APPROVED_ORGS || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  if (fromEnv.length) return fromEnv;
  const file = path.join(repoRoot, 'config', 'approved-orgs.json');
  if (!fs.existsSync(file)) return [];
  const parsed = JSON.parse(fs.readFileSync(file, 'utf8'));
  return Array.isArray(parsed.approvedOrgs) ? parsed.approvedOrgs : [];
}

/** Minimal shell-like tokenizer: handles single and double quotes. */
export function tokenize(command) {
  const tokens = [];
  let cur = '';
  let quote = null;
  let has = false;
  for (const ch of command) {
    if (quote) {
      if (ch === quote) quote = null;
      else cur += ch;
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      has = true;
      continue;
    }
    if (/\s/.test(ch)) {
      if (has || cur) tokens.push(cur);
      cur = '';
      has = false;
      continue;
    }
    cur += ch;
    has = true;
  }
  if (has || cur) tokens.push(cur);
  return tokens;
}

function flagValue(args, names) {
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    for (const n of names) {
      if (a === n) return args[i + 1] ?? '';
      if (a.startsWith(n + '=')) return a.slice(n.length + 1);
    }
  }
  return null;
}

/**
 * Checks one sf invocation, given as argv after the `sf` binary.
 * @returns {{allowed: boolean, reason: string}}
 */
export function checkSfArgs(args, approvedOrgs) {
  if (args.length === 0) return { allowed: false, reason: 'empty sf command' };
  const positional = [];
  for (const a of args) {
    if (a.startsWith('-')) break;
    positional.push(a);
  }
  const rule = READ_ONLY_COMMANDS.find((r) => {
    if (r.cmd[0].startsWith('-')) return args[0] === r.cmd[0];
    return r.cmd.every((part, i) => positional[i] === part);
  });
  if (!rule) {
    return {
      allowed: false,
      reason: `"sf ${positional.join(' ') || args[0]}" is not on the read-only allowlist`,
    };
  }
  for (const f of FORBIDDEN_FLAGS) {
    if (args.some((a) => a === f || a.startsWith(f + '='))) {
      return { allowed: false, reason: `flag ${f} is not allowed` };
    }
  }
  if (!rule.needsOrg) return { allowed: true, reason: 'local-only command' };
  const org = flagValue(args, ORG_FLAGS);
  if (!org) {
    return {
      allowed: false,
      reason: 'org commands must pass --target-org explicitly (the CLI default org is never used)',
    };
  }
  if (!approvedOrgs.includes(org)) {
    return { allowed: false, reason: `org alias "${org}" is not in the approved list` };
  }
  if (rule.soqlOnly) {
    const q = flagValue(args, ['--query', '-q']) || '';
    if (!/^\s*select\s/i.test(q)) {
      return { allowed: false, reason: 'data query must be a SELECT statement' };
    }
    if (args.some((a) => a === '--file' || a === '-f')) {
      return { allowed: false, reason: 'data query from a file is not allowed (cannot inspect it)' };
    }
  }
  return { allowed: true, reason: `read-only: sf ${rule.cmd.join(' ')}` };
}

/**
 * Checks a full shell command line (as Claude's Bash tool would run it).
 * Every segment that invokes sf/sfdx must pass; other segments are ignored here.
 */
export function checkShellCommand(command, approvedOrgs) {
  const segments = command
    .split(/&&|\|\||;|\||\n|`|\$\(/)
    .map((s) => s.trim())
    .filter(Boolean);
  const results = [];
  for (const seg of segments) {
    let tokens = tokenize(seg);
    // Drop leading env assignments (FOO=bar sf ...) and runners (npx, call, &).
    while (tokens.length && (/^[A-Za-z_][A-Za-z0-9_]*=/.test(tokens[0]) || ['npx', 'call', '&', 'exec', 'command'].includes(tokens[0]))) {
      tokens = tokens.slice(1);
    }
    if (!tokens.length) continue;
    const bin = tokens[0].replace(/\\/g, '/').split('/').pop().replace(/\.(cmd|exe|bat)$/i, '');
    if (bin === 'sfdx') {
      results.push({ segment: seg, allowed: false, reason: 'legacy sfdx commands are not allowed; use sf' });
      continue;
    }
    if (bin !== 'sf' && bin !== '@salesforce/cli') continue;
    results.push({ segment: seg, ...checkSfArgs(tokens.slice(1), approvedOrgs) });
  }
  const denied = results.filter((r) => !r.allowed);
  return {
    allowed: denied.length === 0,
    checked: results,
    reason: denied.length ? denied.map((d) => d.reason).join('; ') : 'no disallowed sf commands',
  };
}
