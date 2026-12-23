#!/usr/bin/env node
// Checks what each part of the lab needs and says how to fix what is missing. Changes nothing.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { LAB_ROOT, loadLabConfig } from '../packages/shared/src/config.mjs';
import { run } from '../packages/shared/src/sf-cli.mjs';

const rows = [];
const add = (state, what, neededFor, fix = '') => rows.push({ state, what, neededFor, fix });

const major = Number(process.versions.node.split('.')[0]);
add(major >= 22 ? 'ok' : 'missing', `Node ${process.versions.node}`, 'everything', major >= 22 ? '' : 'Install Node 22 or newer.');
add(fs.existsSync(path.join(LAB_ROOT, 'node_modules')) ? 'ok' : 'missing', 'npm packages', 'Jest suites, MCP server, web app', 'Run: npm install   (the analyzers and architecture tools work without it)');

let orgs = [];
try {
  const { config, file } = loadLabConfig(LAB_ROOT);
  orgs = config.allowedOrgs || [];
  add(orgs.length ? 'ok' : 'missing', `.sfai.json allows: ${orgs.join(', ') || 'no org'}`, 'anything that talks to Salesforce', `Edit allowedOrgs in ${path.relative(process.cwd(), file || path.join(LAB_ROOT, '.sfai.json')) || '.sfai.json'}. List only personal dev or scratch orgs.`);
} catch (e) {
  add('missing', '.sfai.json is not valid', 'anything that talks to Salesforce', e.message);
}

const sf = run('sf', ['--version']);
add(sf.status === 0 ? 'ok' : 'missing', `Salesforce CLI ${sf.stdout.split(/\s/)[0] || ''}`, 'org commands', 'npm install --global @salesforce/cli');
if (sf.status === 0) {
  const r = run('sf', ['org', 'list', '--json', '--skip-connection-status']);
  let known = [];
  try {
    const res = JSON.parse(r.stdout.slice(r.stdout.indexOf('{'))).result;
    known = Object.values(res).flat().map((o) => o.alias).filter(Boolean);
  } catch { /* reported per org below */ }
  for (const o of orgs) add(known.includes(o) ? 'ok' : 'missing', `org alias ${o}`, 'deploys, live checks, demo', `sf org login web --alias ${o}`);
}

const claude = spawnSync('claude', ['auth', 'status'], { encoding: 'utf8', shell: process.platform === 'win32', timeout: 30000 });
let loggedIn = false;
try { loggedIn = JSON.parse(claude.stdout).loggedIn === true; } catch { /* not installed or unreadable */ }
add(loggedIn ? 'ok' : 'optional', `Claude Code CLI ${loggedIn ? 'signed in' : 'not signed in'}`, 'paid benchmarks and the Claude runtime only', 'claude auth login');

for (const r of rows) console.log(`${r.state.toUpperCase().padEnd(9)} ${r.what}\n          needed for: ${r.neededFor}${r.state === 'ok' ? '' : `\n          fix: ${r.fix}`}`);
process.exitCode = rows.some((r) => r.state === 'missing') ? 1 : 0;
