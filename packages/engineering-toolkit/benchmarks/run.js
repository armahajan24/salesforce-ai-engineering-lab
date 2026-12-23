#!/usr/bin/env node
'use strict';

/**
 * Benchmark runner: generic Claude Code vs Claude Code + sf-ai-toolkit plugin on the
 * same Salesforce tasks, headless (`claude -p`).
 *
 *   node benchmarks/run.js --reps 4 --model sonnet            # full matrix (3 tasks x 2 arms x 4)
 *   node benchmarks/run.js --tasks T2 --arms toolkit --reps 1  # one run
 *   node benchmarks/run.js --dry-run                          # print commands only
 *
 * Fairness / isolation rules (see benchmarks/README.md):
 * - Identical prompt, model, tools and flags in both arms; the ONLY difference is
 *   `--plugin-dir plugins/sf-ai-toolkit` in the toolkit arm.
 * - Workspaces live in the OS temp dir, outside this repo, so this repo's CLAUDE.md is
 *   never auto-discovered. `--setting-sources project` keeps the user's own settings,
 *   plugins, hooks and agents out of both arms; `--strict-mcp-config` disables MCP.
 * - No Bash tool in either arm: the model cannot run `sf`, so no benchmark run can touch
 *   any org. Scoring (score.js) does the org validation afterwards, against one
 *   allowlisted org.
 * - Arm order alternates per repetition to spread time-of-day/load effects.
 */

const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
const PLUGIN = path.join(ROOT, 'plugins', 'sf-ai-toolkit');
const TASKS_DIR = path.join(__dirname, 'tasks');
const RESULTS = path.join(__dirname, 'results');
const WORK = path.join(os.tmpdir(), 'sfai-bench');

function arg(name, def) {
  const i = process.argv.indexOf(`--${name}`);
  return i === -1 ? def : process.argv[i + 1];
}
const DRY = process.argv.includes('--dry-run');
const reps = Number(arg('reps', '4'));
const model = arg('model', 'sonnet');
const maxBudget = arg('max-budget-usd', '3');
const taskFilter = arg('tasks', 'T1,T2,T3').split(',');
const arms = arg('arms', 'baseline,toolkit').split(',');
const tag = arg('tag', new Date().toISOString().slice(0, 10));

const TOOLS = 'Read,Write,Edit,Glob,Grep,Skill';

function copyDir(src, dst) {
  fs.mkdirSync(dst, { recursive: true });
  for (const e of fs.readdirSync(src, { withFileTypes: true })) {
    const s = path.join(src, e.name);
    const d = path.join(dst, e.name);
    if (e.isDirectory()) copyDir(s, d);
    else fs.copyFileSync(s, d);
  }
}

function listFiles(dir, base = dir, out = []) {
  if (!fs.existsSync(dir)) return out;
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) listFiles(p, base, out);
    else out.push(path.relative(base, p).replace(/\\/g, '/'));
  }
  return out;
}

/** Child env: drop the parent desktop session's Claude/Anthropic variables so the child
 * CLI uses its own stored login and is not forced into bare/SIMPLE mode. */
function childEnv() {
  const env = {};
  for (const [k, v] of Object.entries(process.env)) {
    if (/^(CLAUDE|ANTHROPIC)/i.test(k) || k === 'CLAUDECODE') continue;
    env[k] = v;
  }
  return env;
}

/** Resolve the Claude Code CLI as `node <cli.js>` so no shell (and no argument quoting) is involved. */
function claudeCommand() {
  if (process.env.SFAI_CLAUDE_CLI) return [process.execPath, process.env.SFAI_CLAUDE_CLI];
  const r = spawnSync(process.platform === 'win32' ? 'where' : 'which', ['claude'], { encoding: 'utf8' });
  for (const candidate of (r.stdout || '').split(/\r?\n/).filter(Boolean)) {
    const cli = path.join(path.dirname(candidate), 'node_modules', '@anthropic-ai', 'claude-code', 'cli.js');
    if (fs.existsSync(cli)) return [process.execPath, cli];
  }
  return ['claude'];
}

function buildArgs(arm) {
  // The prompt goes in on stdin (`claude -p` reads it from there): no shell quoting issues.
  const args = [
    '-p',
    '--model', model,
    '--output-format', 'stream-json', '--verbose', '--include-hook-events',
    '--tools', TOOLS,
    '--permission-mode', 'acceptEdits',
    '--setting-sources', 'project',
    '--strict-mcp-config',
    '--no-session-persistence',
    '--max-budget-usd', maxBudget
  ];
  if (arm === 'toolkit') args.push('--plugin-dir', PLUGIN);
  return args;
}

function summarise(events) {
  const init = events.find((e) => e.type === 'system' && e.subtype === 'init') || {};
  const result = events.find((e) => e.type === 'result') || null;
  const toolUses = [];
  let hookFeedback = 0;
  for (const e of events) {
    if (e.type === 'assistant' && e.message && Array.isArray(e.message.content)) {
      for (const c of e.message.content) if (c.type === 'tool_use') toolUses.push({ name: c.name, input: c.name === 'Skill' ? c.input : undefined });
    }
    if (e.type === 'system' && /hook/i.test(e.subtype || '') && JSON.stringify(e).includes('sf-ai-toolkit')) hookFeedback++;
  }
  return {
    model: init.model,
    plugins: init.plugins,
    skillsAvailable: (init.skills || []).filter((s) => s.startsWith('sf-ai-toolkit')),
    agentsAvailable: (init.agents || []).filter((s) => s.startsWith('sf-ai-toolkit')),
    toolUseCounts: toolUses.reduce((m, t) => ((m[t.name] = (m[t.name] || 0) + 1), m), {}),
    skillsInvoked: toolUses.filter((t) => t.name === 'Skill').map((t) => t.input && (t.input.skill || t.input.command)),
    toolkitHookEvents: hookFeedback,
    result
  };
}

/** Refuse to start (and record nothing) unless the standalone CLI is logged in. */
function assertLoggedIn() {
  const [exe, ...pre] = claudeCommand();
  const r = spawnSync(exe, [...pre, 'auth', 'status'], { env: childEnv(), encoding: 'utf8', timeout: 60000 });
  let status = null;
  try { status = JSON.parse(r.stdout || ''); } catch { /* not JSON */ }
  if (!status || status.loggedIn !== true) {
    console.error('Benchmark not run: standalone claude CLI not logged in (`claude auth status`).');
    console.error('Run `claude auth login` in a terminal, then re-run this command. Nothing was recorded.');
    process.exit(3);
  }
}

function main() {
  if (!DRY) assertLoggedIn();
  const tasks = fs.readdirSync(TASKS_DIR).filter((t) => taskFilter.some((f) => t.startsWith(f))).sort();
  fs.mkdirSync(path.join(RESULTS, 'raw'), { recursive: true });
  fs.mkdirSync(path.join(RESULTS, 'runs'), { recursive: true });
  const plan = [];
  for (let rep = 1; rep <= reps; rep++) {
    for (const task of tasks) {
      const order = rep % 2 ? arms : [...arms].reverse();
      for (const arm of order) plan.push({ task, arm, rep });
    }
  }
  console.log(`Plan: ${plan.length} runs (${tasks.join(', ')} x ${arms.join('/')} x ${reps}), model=${model}`);
  for (const { task, arm, rep } of plan) {
    const runId = `${tag}_${task.split('-')[0]}_${arm}_r${rep}`;
    const runFile = path.join(RESULTS, 'runs', `${runId}.json`);
    if (fs.existsSync(runFile) && !process.argv.includes('--force')) {
      console.log(`skip ${runId} (exists)`);
      continue;
    }
    const prompt = fs.readFileSync(path.join(TASKS_DIR, task, 'prompt.md'), 'utf8');
    const ws = path.join(WORK, runId);
    fs.rmSync(ws, { recursive: true, force: true });
    copyDir(path.join(__dirname, 'template'), ws);
    fs.mkdirSync(path.join(ws, 'force-app', 'main', 'default', 'classes'), { recursive: true });
    const starter = path.join(TASKS_DIR, task, 'starter');
    if (fs.existsSync(starter)) copyDir(starter, path.join(ws, 'force-app', 'main', 'default', 'classes'));
    const before = new Map(listFiles(ws).map((f) => [f, fs.readFileSync(path.join(ws, f), 'utf8')]));
    const args = buildArgs(arm);
    if (DRY) {
      console.log(`[dry] ${runId}: ${claudeCommand().join(' ')} ${args.join(' ')} < tasks/${task}/prompt.md  (cwd ${ws})`);
      continue;
    }
    const started = new Date();
    process.stdout.write(`run ${runId} ... `);
    const [exe, ...pre] = claudeCommand();
    const r = spawnSync(exe, [...pre, ...args], {
      cwd: ws, env: childEnv(), encoding: 'utf8', input: prompt, timeout: 20 * 60 * 1000,
      maxBuffer: 256 * 1024 * 1024
    });
    const raw = r.stdout || '';
    fs.writeFileSync(path.join(RESULTS, 'raw', `${runId}.jsonl`), raw);
    const events = raw.split(/\r?\n/).filter(Boolean).map((l) => {
      try { return JSON.parse(l); } catch { return { type: 'unparsed', text: l.slice(0, 200) }; }
    });
    const s = summarise(events);
    // keep produced/changed Apex for scoring
    const outDir = path.join(RESULTS, 'outputs', runId);
    fs.rmSync(outDir, { recursive: true, force: true });
    const produced = [];
    for (const f of listFiles(path.join(ws, 'force-app'), ws)) {
      const now = fs.readFileSync(path.join(ws, f), 'utf8');
      if (before.get(f) === now) continue;
      produced.push(f);
      fs.mkdirSync(path.dirname(path.join(outDir, f)), { recursive: true });
      fs.writeFileSync(path.join(outDir, f), now);
    }
    const record = {
      runId, task, arm, rep, model_requested: model, started: started.toISOString(),
      wall_ms: Date.now() - started.getTime(), exit_code: r.status, stderr_tail: (r.stderr || '').slice(-500),
      command: `claude ${args.map((a) => a.replace(ROOT, '<REPO>')).join(' ')} < benchmarks/tasks/${task}/prompt.md`,
      produced_files: produced,
      ...s,
      // the same fields `claude -p --output-format json` returns, copied from the final result event
      total_cost_usd: s.result && s.result.total_cost_usd,
      duration_ms: s.result && s.result.duration_ms,
      num_turns: s.result && s.result.num_turns,
      usage: s.result && s.result.usage,
      is_error: s.result ? s.result.is_error : true
    };
    fs.writeFileSync(runFile, JSON.stringify(record, null, 2));
    console.log(`${record.is_error ? 'ERROR' : 'ok'} $${record.total_cost_usd} ${record.duration_ms}ms files=${produced.length} hooks=${s.toolkitHookEvents} skills=${s.skillsInvoked.join('|') || '-'}`);
    if (s.result && /Not logged in/i.test(s.result.result || '')) {
      console.error('claude CLI is not logged in. Run `claude auth login` in a terminal, then re-run.');
      fs.rmSync(runFile);
      fs.rmSync(path.join(RESULTS, 'raw', `${runId}.jsonl`), { force: true });
      fs.rmSync(outDir, { recursive: true, force: true });
      process.exit(3);
    }
  }
}

main();
