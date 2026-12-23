#!/usr/bin/env node
// Local regression: every suite that needs no org, no network and no model.
// Independent suites run at the same time; output is printed only for failures.
//   node scripts/test-all.mjs [--only <name,name>] [--list]
import { spawn } from 'node:child_process';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SUITES = [
  { name: 'shared', cwd: 'packages/shared', cmd: 'npm test' },
  { name: 'toolkit', cwd: 'packages/engineering-toolkit', cmd: 'npm test' },
  { name: 'advisor', cwd: 'packages/architecture-advisor', cmd: 'npm test' },
  { name: 'testing-unit', cwd: 'packages/testing-framework', cmd: 'npm run test:unit' },
  { name: 'testing-stubs', cwd: 'packages/testing-framework', cmd: 'npm run test:stubs' },
  { name: 'testing-selfcheck', cwd: 'packages/testing-framework', cmd: 'npm run selfcheck' },
  { name: 'flagship-lwc', cwd: 'salesforce', cmd: 'npx sfdx-lwc-jest -- --config jest.config.cjs' },
  { name: 'flagship-defects', cwd: '.', cmd: 'node packages/testing-framework/framework/flagship/run-defects.mjs' },
  { name: 'headless-unit', cwd: 'packages/headless-ai/app', cmd: 'npx vitest run' },
  { name: 'headless-types', cwd: 'packages/headless-ai/app', cmd: 'npx tsc --noEmit' },
  { name: 'portal-types', cwd: 'apps/demo-portal', cmd: 'npx tsc -p tsconfig.json --noEmit' },
];

const at = process.argv.indexOf('--only');
const only = at > 0 ? String(process.argv[at + 1]).split(',') : null;
const unknown = (only || []).filter((n) => !SUITES.some((s) => s.name === n));
if (process.argv.includes('--list') || unknown.length) {
  if (unknown.length) console.error(`Unknown suite: ${unknown.join(', ')}`);
  console.log(SUITES.map((s) => `${s.name.padEnd(18)} ${s.cwd}: ${s.cmd}`).join('\n'));
  process.exit(unknown.length ? 1 : 0);
}

const queue = SUITES.filter((s) => !only || only.includes(s.name));
const results = [];
const runSuite = (s) =>
  new Promise((resolve) => {
    const started = Date.now();
    const child = spawn(s.cmd, { cwd: path.join(ROOT, s.cwd), shell: true, env: { ...process.env, NO_COLOR: '1', FORCE_COLOR: '0' } });
    let out = '';
    child.stdout.on('data', (d) => (out += d));
    child.stderr.on('data', (d) => (out += d));
    child.on('close', (code) => {
      results.push({ ...s, code, out });
      const count = /(?:ℹ|#) pass (\d+)/.exec(out)?.[1] ?? /Tests:?\s+(?:.*?)(\d+) passed/.exec(out)?.[1];
      console.log(`${code === 0 ? 'PASS' : 'FAIL'}  ${s.name.padEnd(18)} ${((Date.now() - started) / 1000).toFixed(1).padStart(6)}s${count ? `  ${count} passed` : ''}`);
      resolve();
    });
  });

const started = Date.now();
// Half the cores: several suites start their own workers.
const slots = Math.max(2, Math.floor(os.availableParallelism() / 2));
await Promise.all(Array.from({ length: slots }, async () => { while (queue.length) await runSuite(queue.shift()); }));

const failed = results.filter((r) => r.code !== 0);
for (const f of failed) {
  // Name the failing tests first: in a long log they are far from the end.
  const lines = f.out.split('\n');
  const marks = lines.flatMap((l, i) => (/^\s*(not ok|✖|×|FAIL|●)/.test(l) ? [lines.slice(i, i + 12).join('\n')] : [])).slice(0, 5);
  console.error(`\n===== ${f.name} =====\n${marks.length ? marks.join('\n...\n') : f.out.slice(-4000)}`);
}
console.log(`\n${results.length - failed.length}/${results.length} suites passed in ${((Date.now() - started) / 1000).toFixed(1)}s`);
process.exitCode = failed.length ? 1 : 0;
