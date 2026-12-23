// Shared helpers. No network access except through the sf CLI, always with an explicit org.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
// Work dir lives outside the repo: the sf CLI silently skips git-ignored paths when deploying.
export const WORK = process.env.TF_WORK_DIR || path.join(os.tmpdir(), 'tf-work');
export const TARGET_ORG = process.env.TF_TARGET_ORG || 'LinkedinOrg';

export function readJson(p) {
  return JSON.parse(fs.readFileSync(p, 'utf8'));
}

export function writeJson(p, data) {
  fs.mkdirSync(path.dirname(p), { recursive: true });
  fs.writeFileSync(p, JSON.stringify(data, null, 2) + '\n');
}

export function listFiles(dir, base = dir) {
  if (!fs.existsSync(dir)) return [];
  const out = [];
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, e.name);
    if (e.isDirectory()) out.push(...listFiles(full, base));
    else out.push(path.relative(base, full).split(path.sep).join('/'));
  }
  return out.sort();
}

export function run(cmd, args, opts = {}) {
  const started = Date.now();
  // On Windows, sf is a .cmd shim and must run through the shell: quote anything cmd.exe would split.
  if (process.platform === 'win32') args = args.map((a) => (/[\s"&|<>^()]/.test(a) ? `"${a.replace(/"/g, '""')}"` : a));
  const res = spawnSync(cmd, args, {
    cwd: opts.cwd || ROOT,
    encoding: 'utf8',
    shell: process.platform === 'win32',
    maxBuffer: 256 * 1024 * 1024,
    env: { ...process.env, SF_SKIP_NEW_VERSION_CHECK: 'true', SF_DISABLE_TELEMETRY: 'true', ...(opts.env || {}) },
    timeout: opts.timeout
  });
  return { status: res.status, stdout: res.stdout || '', stderr: res.stderr || '', ms: Date.now() - started };
}

// Run an sf command with --json and parse it. Refuses to run without the explicit target org.
export function sfJson(args, opts = {}) {
  if (!args.includes('--target-org')) throw new Error('sf calls must pass --target-org explicitly');
  const r = run('sf', [...args, '--json'], opts);
  let json;
  try {
    json = JSON.parse(r.stdout.slice(r.stdout.indexOf('{')));
  } catch {
    json = { status: 1, message: 'unparseable sf output', raw: r.stdout.slice(0, 2000) + r.stderr.slice(0, 2000) };
  }
  return { ...json, ms: r.ms };
}

// Base name of a path written on any OS. Node's `path` on Linux does not split on `\\`, so raw
// evidence produced on Windows (`apps\\order-pricing\\...`) would otherwise never match there.
export const fileBase = (f) => path.posix.basename(String(f || '').replace(/\\/g, '/'));
