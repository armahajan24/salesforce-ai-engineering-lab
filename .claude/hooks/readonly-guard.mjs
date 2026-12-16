#!/usr/bin/env node
// Claude Code PreToolUse hook (matcher: Bash).
// Blocks any `sf` command that is not on the read-only allowlist or that targets
// an org alias outside config/approved-orgs.json. Exit code 2 = block; the
// stderr message is shown to Claude so it can explain or choose another way.

import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkShellCommand, loadApprovedOrgs } from '../../src/lib/readonly-policy.mjs';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

let raw = '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', (d) => (raw += d));
process.stdin.on('end', () => {
  let input;
  try {
    input = JSON.parse(raw || '{}');
  } catch {
    process.stderr.write('readonly-guard: could not parse hook input; blocking to be safe.\n');
    process.exit(2);
  }
  const command = input?.tool_input?.command;
  if (input?.tool_name !== 'Bash' || typeof command !== 'string') process.exit(0);
  const verdict = checkShellCommand(command, loadApprovedOrgs(repoRoot));
  if (verdict.allowed) process.exit(0);
  process.stderr.write(
    `Blocked by the read-only org policy (docs/SECURITY-AND-PRIVACY.md): ${verdict.reason}. ` +
      'This project may only retrieve, list, describe and SELECT from an approved org.\n',
  );
  process.exit(2);
});
