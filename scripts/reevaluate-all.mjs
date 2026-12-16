#!/usr/bin/env node
// Re-scores every finished run with the current validator, so all runs in a
// results table are judged by the same validator version. Designs are not changed.
//   node scripts/reevaluate-all.mjs

import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

const FIXTURES = ['apex-heavy-org', 'flow-heavy-org'];
for (const dir of ['runs', 'runs-org']) {
  const base = path.join('experiments', dir);
  if (!fs.existsSync(base)) continue;
  for (const id of fs.readdirSync(base).sort()) {
    const metaFile = path.join(base, id, 'run.json');
    if (!fs.existsSync(metaFile) || !fs.existsSync(path.join(base, id, 'design.md'))) continue;
    const meta = JSON.parse(fs.readFileSync(metaFile, 'utf8'));
    const args = ['scripts/advise.mjs', '--evaluate-only', '--harness', meta.harness || 'claude-cli', '--requirement', meta.requirementFile, '--mode', meta.mode, '--run-id', id];
    if (meta.target.startsWith('org:')) args.push('--snapshot', path.join('.org-snapshots', meta.target.slice(4)));
    else {
      args.push('--target', `fixtures/${meta.target}`);
      for (const f of FIXTURES.filter((x) => x !== meta.target)) args.push('--other', `${f}=fixtures/${f}`);
    }
    const r = spawnSync(process.execPath, args, { encoding: 'utf8' });
    process.stdout.write(r.stdout || r.stderr);
  }
}
