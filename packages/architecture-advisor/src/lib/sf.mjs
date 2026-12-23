// The only place this project spawns the Salesforce CLI.
// Every call is checked against the read-only policy before it runs.

import { spawnSync } from 'node:child_process';
import { checkSfArgs, loadApprovedOrgs } from './readonly-policy.mjs';

const SF_BIN = process.platform === 'win32' ? 'sf.cmd' : 'sf';

function quoteWin(a) {
  if (a === '' || /[\s"&|<>^()]/.test(a)) return '"' + a.replace(/"/g, '\\"') + '"';
  return a;
}

/**
 * Runs `sf <args> --json` after the read-only policy approves it.
 * Throws if the policy refuses or the command fails.
 */
export function sfJson(args, { repoRoot = process.cwd(), cwd = process.cwd(), timeoutMs = 600000 } = {}) {
  const approved = loadApprovedOrgs(repoRoot);
  const verdict = checkSfArgs(args, approved);
  if (!verdict.allowed) {
    throw new Error(`Refused by read-only policy: ${verdict.reason}`);
  }
  const full = [...args, '--json'];
  const res =
    process.platform === 'win32'
      ? spawnSync([SF_BIN, ...full.map(quoteWin)].join(' '), { cwd, shell: true, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024, timeout: timeoutMs })
      : spawnSync(SF_BIN, full, { cwd, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024, timeout: timeoutMs });
  const out = (res.stdout || '').trim();
  let parsed;
  try {
    parsed = JSON.parse(out.slice(out.indexOf('{')));
  } catch {
    throw new Error(`sf ${args.slice(0, 3).join(' ')} returned non-JSON output (exit ${res.status}): ${(res.stderr || out).slice(0, 500)}`);
  }
  if (parsed.status !== 0) {
    throw new Error(`sf ${args.slice(0, 3).join(' ')} failed: ${parsed.message || parsed.name}`);
  }
  return parsed.result;
}
