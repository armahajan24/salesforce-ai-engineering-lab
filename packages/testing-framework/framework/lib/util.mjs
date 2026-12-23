// Shared helpers. No network access except through the sf CLI, always with an explicit org.
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import { run as runCommand, sfJson as runSfJson } from '../../../shared/src/sf-cli.mjs';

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

export const run = (cmd, args, opts = {}) => runCommand(cmd, args, { cwd: ROOT, ...opts });

// Run an sf command with --json and parse it. Refuses to run without the explicit target org.
export const sfJson = (args, opts = {}) => runSfJson(args, { cwd: ROOT, ...opts });

// Base name of a path written on any OS. Node's `path` on Linux does not split on `\\`, so raw
// evidence produced on Windows (`apps\\order-pricing\\...`) would otherwise never match there.
export const fileBase = (f) => path.posix.basename(String(f || '').replace(/\\/g, '/'));
