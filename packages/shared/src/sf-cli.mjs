// One way to spawn the Salesforce CLI. Used by the testing framework, the architecture advisor and
// the lab scripts. (The headless app keeps its own async wrapper: it handles access tokens.)
import { spawnSync } from 'node:child_process';
import orgGuard from '../../engineering-toolkit/plugins/sf-ai-toolkit/lib/org-guard.js';
import { loadLabConfig } from './config.mjs';

const isWin = process.platform === 'win32';

// On Windows `sf` is a .cmd shim that must run through cmd.exe: quote anything cmd.exe would split.
export const winQuote = (a) => (a === '' || /[\s"&|<>^()%!,;=]/.test(a) ? `"${String(a).replace(/"/g, '""')}"` : a);

export function run(cmd, args, { cwd = process.cwd(), env = {}, timeout } = {}) {
  const started = Date.now();
  const res = spawnSync(isWin ? [cmd, ...args.map(winQuote)].join(' ') : cmd, isWin ? [] : args, {
    cwd,
    encoding: 'utf8',
    shell: isWin,
    maxBuffer: 256 * 1024 * 1024,
    env: { ...process.env, SF_SKIP_NEW_VERSION_CHECK: 'true', SF_DISABLE_TELEMETRY: 'true', ...env },
    timeout,
  });
  return { status: res.status, stdout: res.stdout || '', stderr: res.stderr || '', ms: Date.now() - started };
}

/** Run `sf ... --json`. The target org must be explicit and, when `.sfai.json` lists orgs, on that list. */
export function sfJson(args, opts = {}) {
  if (!args.some((a) => a === '--target-org' || a === '-o' || a.startsWith('--target-org='))) {
    throw new Error('sf calls must pass --target-org explicitly');
  }
  const { config } = loadLabConfig(opts.cwd);
  const allowedOrgs = process.env.TF_ALLOW_OTHER_ORG ? [] : config.allowedOrgs;
  if (!allowedOrgs.length && !process.env.TF_ALLOW_OTHER_ORG) throw new Error('No allowedOrgs in .sfai.json: refusing to contact an org.');
  const verdict = orgGuard.evaluateArgs(args, { ...config, allowedOrgs });
  if (!verdict.allow) throw new Error(`Refused by the lab org policy: ${verdict.reasons.join(' ')}`);
  const r = run('sf', [...args, '--json'], opts);
  try {
    return { ...JSON.parse(r.stdout.slice(r.stdout.indexOf('{'))), ms: r.ms };
  } catch {
    return { status: 1, message: 'unparseable sf output', unparseable: true, exitCode: r.status, raw: r.stdout.slice(0, 2000) + r.stderr.slice(0, 2000), ms: r.ms };
  }
}
