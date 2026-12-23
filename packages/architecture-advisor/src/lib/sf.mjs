// The only place this package spawns the Salesforce CLI.
// Every call is checked against the read-only policy before it runs.

import { sfJson as runSfJson } from '../../../shared/src/sf-cli.mjs';
import { checkSfArgs, loadApprovedOrgs } from './readonly-policy.mjs';

/**
 * Runs `sf <args> --json` after the read-only policy approves it.
 * Throws if the policy refuses or the command fails.
 */
export function sfJson(args, { repoRoot = process.cwd(), cwd = process.cwd(), timeoutMs = 600000 } = {}) {
  const verdict = checkSfArgs(args, loadApprovedOrgs(repoRoot));
  if (!verdict.allowed) throw new Error(`Refused by read-only policy: ${verdict.reason}`);
  const what = `sf ${args.slice(0, 3).join(' ')}`;
  const res = runSfJson(args, { cwd, timeout: timeoutMs });
  if (res.unparseable) throw new Error(`${what} returned non-JSON output (exit ${res.exitCode}): ${res.raw.slice(0, 500)}`);
  if (res.status !== 0) throw new Error(`${what} failed: ${res.message || res.name}`);
  return res.result;
}
