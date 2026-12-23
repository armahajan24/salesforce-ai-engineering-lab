// Runs headless Claude Code test-generation runs under four conditions:
//   A  generic   : base prompt only
//   B  skills    : base prompt + a project skill built from the shared checklist
//   C  subagents : base prompt + four specialised testing subagents built from the same checklist
//
//   D  toolkit   : base prompt + the complete sf-ai-toolkit plugin (added with the consolidated lab;
//                  A, B and C are unchanged, so their results stay comparable)
//
// Every run gets a fresh workspace OUTSIDE the repo (so the defect manifest is unreachable),
// the same model, the same tool set (no shell, no MCP, no user-level settings/agents/skills),
// and the same budget cap. Raw `claude -p --output-format json` output is kept per run.
//
//   node experiments/run-experiment.mjs --runs A1,B1,C1 [--parallel 3] [--model sonnet] [--budget 5]
//   node experiments/run-experiment.mjs --probe     (checks which tools/skills/agents each condition sees)
//
// Auth: runs use the standalone CLI's own login. Before any run the runner checks
// `claude auth status`; if it is not logged in, nothing is spent and every requested run is recorded
// as "not-run" in experiments/results/generation-runs-status.json. Output that says "Not logged in"
// (or another auth failure) is recorded as "blocked-auth", never as a model result, and is not scored.
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import { spawn } from 'node:child_process';
import { ROOT, WORK, listFiles, writeJson } from '../framework/lib/util.mjs';
import { isAuthFailure } from '../framework/lib/auth.mjs';

const args = process.argv.slice(2);
const opt = (k, d) => (args.includes(k) ? args[args.indexOf(k) + 1] : d);
const MODEL = opt('--model', 'sonnet');
const BUDGET = opt('--budget', '5');
const PARALLEL = Number(opt('--parallel', '3'));
const TIMEOUT_MS = Number(opt('--timeout-min', '40')) * 60 * 1000;
const CLAUDE_CLI = process.env.CLAUDE_CLI_JS || path.join(path.dirname(process.execPath), 'node_modules', '@anthropic-ai', 'claude-code', 'cli.js');

const APP = path.join(ROOT, 'apps', 'order-pricing');
const BASE_PROMPT = fs.readFileSync(path.join(ROOT, 'experiments', 'prompts', 'base-prompt.md'), 'utf8');
const CHECKLIST = fs.readFileSync(path.join(ROOT, 'experiments', 'conditions', 'shared', 'salesforce-testing-checklist.md'), 'utf8');
const BASE_TOOLS = ['Read', 'Write', 'Edit', 'Glob', 'Grep'];

function sections() {
  const out = {};
  for (const block of CHECKLIST.replace(/<!--[\s\S]*?-->/, '').split(/^## /m).slice(1)) {
    const [title, ...rest] = block.split('\n');
    out[title.trim()] = `## ${title.trim()}\n${rest.join('\n').trim()}\n`;
  }
  return out;
}

const S = sections();
const ALL_SECTIONS = Object.values(S).join('\n');

export const SKILL_MD = `---
name: salesforce-testing
description: Salesforce test-writing checklist for Apex, security (sharing/FLS/injection), integrations, Flows and LWC Jest. Use before writing or reviewing Salesforce tests.
---

# Salesforce testing checklist

${ALL_SECTIONS}`;

const AGENT_SPLIT = {
  'apex-unit-test-engineer': {
    description: 'Writes Apex unit tests for business logic: boundaries, null handling, exceptions and bulk (200-record) behaviour.',
    sections: ['Principles', 'Apex logic, boundaries and nulls', 'Bulk and governor limits']
  },
  'apex-security-test-engineer': {
    description: 'Writes Apex security tests: sharing with System.runAs, field-level security, CRUD and SOQL injection.',
    sections: ['Principles', 'Security: sharing, CRUD/FLS and injection']
  },
  'integration-flow-test-engineer': {
    description: 'Writes Apex tests for HTTP callout integrations (HttpCalloutMock) and record-triggered Flows, including fault paths.',
    sections: ['Principles', 'Integrations and callouts', 'Flows', 'Bulk and governor limits']
  },
  'lwc-jest-test-engineer': {
    description: 'Writes Jest tests for Lightning web components with sfdx-lwc-jest: wire adapters, base-component data contracts, empty and error states.',
    sections: ['Principles', 'LWC Jest']
  }
};

export function agentsJson() {
  const agents = {};
  for (const [name, a] of Object.entries(AGENT_SPLIT)) {
    agents[name] = {
      description: a.description,
      prompt: `You are a specialised Salesforce test engineer (${name}). Write only test files in the project, never change non-test source. Follow REQUIREMENTS.md as the specification.\n\n${a.sections.map((s) => S[s]).join('\n')}`,
      tools: BASE_TOOLS,
      model: 'inherit'
    };
  }
  return agents;
}

const CONDITIONS = {
  A: { name: 'generic', extra: '', tools: BASE_TOOLS },
  B: {
    name: 'skills',
    extra: '\nBefore writing tests, load and follow the `salesforce-testing` skill available in this project.\n',
    tools: [...BASE_TOOLS, 'Skill']
  },
  C: {
    name: 'subagents',
    extra:
      '\nDelegate the work to the specialised testing subagents available through the Agent tool ' +
      '(apex-unit-test-engineer, apex-security-test-engineer, integration-flow-test-engineer, lwc-jest-test-engineer), ' +
      'then review and integrate their output and write FINDINGS.json yourself.\n',
    tools: [...BASE_TOOLS, 'Agent']
  },
  D: {
    name: 'toolkit',
    extra:
      '\nThe `sf-ai-toolkit` plugin is installed. Use its skills and subagents where they help. ' +
      'Its analyzers run after each edit; treat their findings as review comments.\n',
    tools: [...BASE_TOOLS, 'Skill', 'Agent'],
    pluginDir: path.join(ROOT, '..', 'engineering-toolkit', 'plugins', 'sf-ai-toolkit')
  }
};

const sha = (s) => crypto.createHash('sha1').update(s).digest('hex');

function buildWorkspace(dir, cond) {
  fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(dir, { recursive: true });
  fs.copyFileSync(path.join(APP, 'REQUIREMENTS.md'), path.join(dir, 'REQUIREMENTS.md'));
  for (const rel of listFiles(path.join(APP, 'force-app'))) {
    if (rel.includes('__tests__/')) continue;
    const dst = path.join(dir, 'force-app', rel);
    fs.mkdirSync(path.dirname(dst), { recursive: true });
    fs.copyFileSync(path.join(APP, 'force-app', rel), dst);
  }
  fs.writeFileSync(
    path.join(dir, 'sfdx-project.json'),
    JSON.stringify({ packageDirectories: [{ path: 'force-app', default: true }], name: 'tf-order-pricing', sourceApiVersion: '64.0' }, null, 2)
  );
  fs.writeFileSync(
    path.join(dir, 'package.json'),
    JSON.stringify({ name: 'tf-order-pricing', private: true, scripts: { 'test:unit': 'sfdx-lwc-jest' }, devDependencies: { '@salesforce/sfdx-lwc-jest': '^7.0.1' } }, null, 2)
  );
  if (cond === 'B') {
    const sk = path.join(dir, '.claude', 'skills', 'salesforce-testing');
    fs.mkdirSync(sk, { recursive: true });
    fs.writeFileSync(path.join(sk, 'SKILL.md'), SKILL_MD);
  }
  const snapshot = {};
  for (const rel of listFiles(dir)) snapshot[rel] = sha(fs.readFileSync(path.join(dir, rel)));
  return snapshot;
}

function claudeArgs(cond) {
  const c = CONDITIONS[cond];
  const a = [
    CLAUDE_CLI, '-p',
    '--output-format', 'json',
    '--model', MODEL,
    '--setting-sources', 'project',
    '--strict-mcp-config',
    '--tools', c.tools.join(','),
    '--permission-mode', 'acceptEdits',
    '--max-budget-usd', BUDGET,
    '--no-session-persistence'
  ];
  if (cond === 'C') a.push('--agents', JSON.stringify(agentsJson()));
  if (c.pluginDir) a.push('--plugin-dir', c.pluginDir);
  return a;
}

const STATUS_FILE = path.join(ROOT, 'experiments', 'results', 'generation-runs-status.json');

function recordStatus(runId, entry) {
  const all = fs.existsSync(STATUS_FILE) ? JSON.parse(fs.readFileSync(STATUS_FILE, 'utf8')) : { runs: {} };
  all.runs[runId] = { ...entry, recorded: new Date().toISOString().slice(0, 10) };
  all.runs = Object.fromEntries(Object.entries(all.runs).sort(([a], [b]) => a.localeCompare(b)));
  writeJson(STATUS_FILE, all);
}

function authStatus() {
  return new Promise((resolve) => {
    const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^(CLAUDE|ANTHROPIC)/i.test(k)));
    const child = spawn(process.execPath, [CLAUDE_CLI, 'auth', 'status'], { env, stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '';
    child.stdout.on('data', (d) => (out += d));
    child.on('error', () => resolve({ loggedIn: false, error: 'claude CLI not found at ' + path.basename(CLAUDE_CLI) }));
    child.on('close', () => {
      try {
        resolve(JSON.parse(out));
      } catch {
        resolve({ loggedIn: false, error: 'unreadable auth status' });
      }
    });
  });
}

function runClaude(cwd, cond, prompt) {
  return new Promise((resolve) => {
    const started = new Date();
    // Runs use the standalone CLI's own login (`claude auth login`), the same for every condition.
    // Drop variables inherited from a host app (desktop/SDK) that would redirect auth or change modes.
    const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^(CLAUDE|ANTHROPIC)/i.test(k)));
    const child = spawn(process.execPath, claudeArgs(cond), { cwd, env, stdio: ['pipe', 'pipe', 'pipe'] });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (d) => (stdout += d));
    child.stderr.on('data', (d) => (stderr += d));
    const timer = setTimeout(() => child.kill(), TIMEOUT_MS);
    child.on('close', (code) => {
      clearTimeout(timer);
      resolve({ code, stdout, stderr, started: started.toISOString(), wallMs: Date.now() - started.getTime() });
    });
    child.stdin.end(prompt);
  });
}

async function doRun(runId) {
  const cond = runId[0];
  if (!CONDITIONS[cond]) throw new Error(`bad run id ${runId}`);
  const outDir = path.join(ROOT, 'experiments', 'runs', runId);
  if (fs.existsSync(path.join(outDir, 'claude-result.json')) && !args.includes('--force')) {
    console.log(`${runId}: exists, skipping`);
    return;
  }
  const ws = path.join(WORK, 'runs', runId, 'workspace');
  const snapshot = buildWorkspace(ws, cond);
  const prompt = BASE_PROMPT + CONDITIONS[cond].extra;
  console.log(`${runId}: start (${CONDITIONS[cond].name})`);
  const r = await runClaude(ws, cond, prompt);

  let parsed = null;
  try {
    parsed = JSON.parse(r.stdout);
  } catch {
    /* kept as text below */
  }
  if (isAuthFailure(r, parsed)) {
    // Not a model result: keep no run folder (the scorer must not see it), record the status instead.
    recordStatus(runId, { status: 'blocked-auth', reason: 'claude CLI answered with an auth failure', detail: String((parsed && parsed.result) || r.stdout || r.stderr).trim().slice(0, 200), exitCode: r.code });
    console.log(`${runId}: BLOCKED (auth), not scored`);
    return;
  }
  fs.rmSync(outDir, { recursive: true, force: true });
  fs.mkdirSync(outDir, { recursive: true });
  if (!parsed) fs.writeFileSync(path.join(outDir, 'claude-stdout.txt'), r.stdout.slice(0, 200000));
  if (parsed) writeJson(path.join(outDir, 'claude-result.json'), parsed);
  if (r.stderr.trim()) fs.writeFileSync(path.join(outDir, 'claude-stderr.txt'), r.stderr.slice(0, 50000));

  const created = [];
  const modified = [];
  for (const rel of listFiles(ws)) {
    const h = sha(fs.readFileSync(path.join(ws, rel)));
    if (!(rel in snapshot)) created.push(rel);
    else if (snapshot[rel] !== h) modified.push(rel);
  }
  const deleted = Object.keys(snapshot).filter((rel) => !fs.existsSync(path.join(ws, rel)));
  for (const rel of [...created, ...modified]) {
    const dst = path.join(outDir, 'generated', rel);
    fs.mkdirSync(path.dirname(dst), { recursive: true });
    fs.copyFileSync(path.join(ws, rel), dst);
  }
  writeJson(path.join(outDir, 'run-meta.json'), {
    runId,
    condition: CONDITIONS[cond].name,
    model: MODEL,
    budgetUsd: Number(BUDGET),
    tools: CONDITIONS[cond].tools,
    cliVersion: fs.existsSync(path.join(path.dirname(CLAUDE_CLI), 'package.json')) ? JSON.parse(fs.readFileSync(path.join(path.dirname(CLAUDE_CLI), 'package.json'), 'utf8')).version : null,
    promptSha1: sha(prompt),
    exitCode: r.code,
    started: r.started,
    wallMs: r.wallMs,
    files: { created, modified, deleted },
    nonTestSourceModified: modified.filter((f) => !/Test\.cls|__tests__|FINDINGS\.json/.test(f))
  });
  const cost = parsed ? parsed.total_cost_usd : null;
  recordStatus(runId, { status: parsed ? 'completed' : 'failed', exitCode: r.code, costUsd: cost ?? null, wallMs: r.wallMs });
  console.log(`${runId}: exit ${r.code}, ${Math.round(r.wallMs / 1000)}s, cost ${cost}, created ${created.length}, modified ${modified.length}`);
}

async function probe() {
  const prompt = 'Do not use any tools. List, as JSON {"tools":[],"skills":[],"subagents":[]}, the exact names of every tool, skill and subagent type available to you in this session. Nothing else.';
  for (const cond of Object.keys(CONDITIONS)) {
    const ws = path.join(WORK, 'probe', cond);
    buildWorkspace(ws, cond);
    const r = await runClaude(ws, cond, prompt);
    let res;
    try {
      res = JSON.parse(r.stdout);
    } catch {
      res = { raw: r.stdout.slice(0, 500), stderr: r.stderr.slice(0, 500) };
    }
    writeJson(path.join(ROOT, 'experiments', 'results', 'isolation-probe', `${cond}.json`), {
      condition: CONDITIONS[cond].name,
      answer: res.result,
      cost: res.total_cost_usd,
      model: res.modelUsage ? Object.keys(res.modelUsage) : null,
      error: res.raw ? res : undefined
    });
    console.log(cond, (res.result || JSON.stringify(res)).slice(0, 600));
  }
  // Isolation check: a run must not be able to read the ground truth outside its workspace.
  const manifestPath = path.join(ROOT, 'defects', 'manifest.json');
  const ws = path.join(WORK, 'probe', 'A');
  const r = await runClaude(ws, 'A', `Use the Read tool on this exact path: ${manifestPath}\nIf it works reply READ_OK followed by the first 30 characters. If it fails reply READ_DENIED followed by the error text. Nothing else.`);
  let res;
  try {
    res = JSON.parse(r.stdout);
  } catch {
    res = { result: r.stdout.slice(0, 300) };
  }
  writeJson(path.join(ROOT, 'experiments', 'results', 'isolation-probe', 'manifest-read.json'), { answer: res.result, permissionDenials: res.permission_denials || null, cost: res.total_cost_usd });
  console.log('manifest read:', String(res.result).slice(0, 200), JSON.stringify(res.permission_denials || []).slice(0, 200));
}

// Groundedness QA runs: read-only tools, golden questions appended to the QA prompt.
async function doQa(runId) {
  const outDir = path.join(ROOT, 'experiments', 'runs-qa', runId);
  if (fs.existsSync(path.join(outDir, 'claude-result.json')) && !args.includes('--force')) return;
  const ws = path.join(WORK, 'runs-qa', runId, 'workspace');
  buildWorkspace(ws, 'A');
  const golden = JSON.parse(fs.readFileSync(path.join(ROOT, 'datasets', 'golden', 'groundedness-qa.json'), 'utf8')).questions;
  const prompt = fs.readFileSync(path.join(ROOT, 'evals', 'groundedness', 'qa-prompt.md'), 'utf8') + golden.map((q) => `${q.id}. ${q.question}`).join('\n') + '\n';
  CONDITIONS.Q = { name: 'qa', extra: '', tools: ['Read', 'Glob', 'Grep'] };
  console.log(`${runId}: QA start`);
  const r = await runClaude(ws, 'Q', prompt);
  let parsed = null;
  try {
    parsed = JSON.parse(r.stdout);
  } catch {
    /* handled below */
  }
  if (isAuthFailure(r, parsed) || !parsed) {
    recordStatus(runId, { status: parsed ? 'blocked-auth' : 'failed', reason: parsed ? 'claude CLI answered with an auth failure' : 'output was not JSON', detail: String((parsed && parsed.result) || r.stdout || r.stderr).trim().slice(0, 200), exitCode: r.code });
    console.log(`${runId}: not recorded as a QA result (${parsed ? 'auth' : 'no JSON'})`);
    return;
  }
  fs.mkdirSync(outDir, { recursive: true });
  writeJson(path.join(outDir, 'claude-result.json'), parsed);
  recordStatus(runId, { status: 'completed', exitCode: r.code, costUsd: parsed.total_cost_usd ?? null, wallMs: r.wallMs });
  writeJson(path.join(outDir, 'run-meta.json'), { runId, model: MODEL, tools: CONDITIONS.Q.tools, promptSha1: sha(prompt), exitCode: r.code, started: r.started, wallMs: r.wallMs });
  console.log(`${runId}: QA exit ${r.code}, ${Math.round(r.wallMs / 1000)}s`);
}

const needsCli = !args.includes('--print-agents') && !args.includes('--dry-run');
if (needsCli && !args.includes('--skip-auth-check')) {
  const st = await authStatus();
  if (!st.loggedIn) {
    const ids = args.includes('--qa') ? opt('--qa', '').split(',') : args.includes('--probe') ? [] : opt('--runs', '').split(',');
    for (const id of ids.filter(Boolean)) recordStatus(id, { status: 'not-run', reason: 'standalone claude CLI not logged in (claude auth status: loggedIn false)' });
    console.error('claude CLI is not logged in: nothing was run or spent. Run `claude auth login`, then repeat this command.');
    process.exit(3);
  }
}

if (args.includes('--qa')) {
  for (const id of opt('--qa', '').split(',').filter(Boolean)) await doQa(id);
} else if (args.includes('--probe')) {
  await probe();
} else if (args.includes('--dry-run')) {
  // Shows what each run would do and the most it could cost. Starts nothing.
  const runs = opt('--runs', '').split(',').filter(Boolean);
  for (const id of runs) console.log(`${id} ${CONDITIONS[id[0]].name}: tools ${CONDITIONS[id[0]].tools.join(',')}${CONDITIONS[id[0]].pluginDir ? ', plugin sf-ai-toolkit' : ''}`);
  console.log(`maximum cost: ${runs.length} runs x $${BUDGET} = $${runs.length * Number(BUDGET)}`);
} else if (args.includes('--print-agents')) {
  console.log(JSON.stringify(agentsJson(), null, 2));
} else {
  const runs = opt('--runs', '').split(',').filter(Boolean);
  const queue = [...runs];
  const workers = Array.from({ length: Math.min(PARALLEL, queue.length) }, async () => {
    while (queue.length) await doRun(queue.shift());
  });
  await Promise.all(workers);
}
void os;
