#!/usr/bin/env node
// Runs the architecture advisor headlessly with `claude -p --output-format json`,
// then validates the design and records tokens, cost and duration.
//
//   node scripts/advise.mjs --requirement requirements/REQ-001-platinum-sla-escalation.md \
//        --target fixtures/apex-heavy-org --mode grounded --run-id r01 \
//        [--other flow-heavy-org=fixtures/flow-heavy-org] [--model <model>] [--dry-run]
//   node scripts/advise.mjs --requirement ... --snapshot .org-snapshots/<alias> --mode grounded --run-id o01
//
// Isolation: the run happens in a fresh temp folder that holds only a copy of the
// metadata source (grounded) or nothing at all (ungrounded). No README, no
// CLAUDE.md, no project settings, no MCP servers. Tools: Read/Grep/Glob or none.

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { buildInventory } from '../src/lib/inventory.mjs';
import { buildDependencyGraph } from '../src/lib/dependencies.mjs';
import { renderInventoryMarkdown } from '../src/lib/render.mjs';
import { validateDesign, renderReport } from '../src/lib/validate.mjs';
import { loadRequirement } from '../src/lib/requirements.mjs';
import { flowVsApexBaseline, normalizeAutomation } from '../src/lib/flow-vs-apex.mjs';

const argv = process.argv.slice(2);
const opt = (n, d = null) => {
  const i = argv.indexOf(n);
  return i >= 0 ? argv[i + 1] : d;
};
const all = (n) => argv.flatMap((a, i) => (a === n ? [argv[i + 1]] : []));

const reqFile = opt('--requirement');
const target = opt('--target');
const snapshot = opt('--snapshot');
const mode = opt('--mode', 'grounded');
const runId = opt('--run-id');
const model = opt('--model');
const maxTurns = opt('--max-turns', '30');
const dryRun = argv.includes('--dry-run');
if (!reqFile || (!target && !snapshot) || !runId || !['grounded', 'ungrounded'].includes(mode)) {
  console.error('Usage: advise.mjs --requirement <file> (--target <fixture> | --snapshot <dir>) --mode grounded|ungrounded --run-id <id>');
  process.exit(2);
}

const repoRoot = process.cwd();
const SKILL_DIR = path.join(repoRoot, '.claude', 'skills', 'salesforce-architecture-advisor');

// ---- inventory -------------------------------------------------------------
let inv;
let graph;
let sourceDir;
let targetLabel;
if (snapshot) {
  inv = JSON.parse(fs.readFileSync(path.join(snapshot, 'inventory.json'), 'utf8'));
  graph = JSON.parse(fs.readFileSync(path.join(snapshot, 'dependencies.json'), 'utf8'));
  sourceDir = path.join(snapshot, 'project', 'force-app');
  targetLabel = inv.source;
} else {
  sourceDir = path.join(target, 'force-app');
  inv = buildInventory(target);
  graph = buildDependencyGraph(inv, target);
  targetLabel = path.basename(path.resolve(target));
}
const others = all('--other').map((spec) => {
  const [label, dir] = spec.split('=');
  return { label, inv: buildInventory(dir) };
});
const req = loadRequirement(reqFile);

// ---- prompt ----------------------------------------------------------------
function skillText() {
  const strip = (s) => s.replace(/^---[\s\S]*?---\s*/, '');
  const parts = [strip(fs.readFileSync(path.join(SKILL_DIR, 'SKILL.md'), 'utf8'))];
  for (const f of fs.readdirSync(path.join(SKILL_DIR, 'references')).sort()) {
    parts.push(`\n---\n# references/${f}\n\n` + fs.readFileSync(path.join(SKILL_DIR, 'references', f), 'utf8'));
  }
  return parts.join('\n');
}

function orgDescription() {
  const file = target ? path.join(target, 'org-description.txt') : snapshot ? path.join(snapshot, 'org-description.txt') : null;
  return file && fs.existsSync(file) ? fs.readFileSync(file, 'utf8').trim() : 'An existing Salesforce org. No other details were provided.';
}

let discovery;
if (mode === 'grounded') {
  discovery = [
    '## Discovery context (deterministic, from scripts/discover.mjs)',
    '',
    'The metadata source of the org is in the current working directory (SFDX source format under force-app/). You may Read, Grep and Glob it. You cannot run commands or reach the org.',
    '',
    renderInventoryMarkdown(inv, graph),
  ].join('\n');
} else {
  discovery = [
    '## Discovery context',
    '',
    'No metadata discovery was run and you have no access to the org or its source. This is everything the team told you about the org:',
    '',
    `> ${orgDescription()}`,
    '',
    'Still produce the full design and the manifest. Mark a component "existing" only if you are confident it exists in this org.',
  ].join('\n');
}

const prompt = [
  'You are acting as a Salesforce solution architect. Follow the skill instructions below exactly.',
  '',
  skillText(),
  '',
  '---',
  '## Requirement',
  '',
  req.body,
  '',
  discovery,
  '',
  '---',
  `Write the design for ${req.facts.id || 'the requirement'} now. Reply with the design document only (no preamble), ending with the advisor-manifest JSON block. Use "requirementId": "${req.facts.id || ''}".`,
].join('\n');


// ---- output folder -----------------------------------------------------------
const outRoot = snapshot ? path.join(repoRoot, 'experiments', 'runs-org') : path.join(repoRoot, 'experiments', 'runs');
const outDir = path.join(outRoot, runId);
fs.mkdirSync(outDir, { recursive: true });

// harness: "claude-cli" (claude -p, default) or "subagent" (--prepare-only, then an
// isolated Claude Code subagent writes design.md, then --evaluate-only).
const harness = opt('--harness', 'claude-cli');
const prepareOnly = argv.includes('--prepare-only');
const evaluateOnly = argv.includes('--evaluate-only');

function evaluate(meta, design) {
  const report = validateDesign(design, inv, { graph, others });
  const baseline = flowVsApexBaseline(inv, req.facts);
  report.flowVsApex = { baseline, ai: normalizeAutomation(report.recommendation?.automation), aiRaw: report.recommendation?.automation ?? null };
  report.flowVsApex.agrees = report.flowVsApex.ai === baseline.recommended;
  fs.writeFileSync(path.join(outDir, 'validation.json'), JSON.stringify(report, null, 2) + '\n');
  fs.writeFileSync(
    path.join(outDir, 'validation.md'),
    renderReport(report) +
      `\n## Flow vs Apex\n\n- AI: ${report.flowVsApex.aiRaw} (normalized: ${report.flowVsApex.ai})\n- Baseline: ${baseline.recommended} (apex ${baseline.scores.apex} / flow ${baseline.scores.flow})\n${baseline.reasons.map((r) => `  - ${r}`).join('\n')}\n`,
  );
  meta.finishedAt = meta.finishedAt || new Date().toISOString();
  meta.metrics = report.metrics;
  meta.flowVsApex = { ai: report.flowVsApex.ai, baseline: baseline.recommended, agrees: report.flowVsApex.agrees };
  fs.writeFileSync(path.join(outDir, 'run.json'), JSON.stringify(meta, null, 2) + '\n');
  const m = report.metrics;
  console.log(
    `[${runId}] hallucinated ${m.hallucinatedExisting}/${m.existingClaims}, text unverified ${m.textUnverified}/${m.textRefs}, ` +
      `ERD unverified ${m.erdUnverified}/${m.erdItems}, missing sections ${m.missingSections}, impact recall ${m.impactRecall == null ? 'n/a' : m.impactRecall.toFixed(2)}, ` +
      `flow-vs-apex ai=${report.flowVsApex.ai} baseline=${baseline.recommended}`,
  );
}

if (evaluateOnly) {
  const meta = JSON.parse(fs.readFileSync(path.join(outDir, 'run.json'), 'utf8'));
  const designFile = path.join(outDir, 'design.md');
  if (!fs.existsSync(designFile)) {
    meta.error = 'design.md was not written';
    fs.writeFileSync(path.join(outDir, 'run.json'), JSON.stringify(meta, null, 2) + '\n');
    console.error(meta.error);
    process.exit(1);
  }
  const usage = opt('--usage');
  if (usage) meta.subagent = JSON.parse(usage);
  meta.finishedAt = new Date().toISOString();
  const workspace = meta.workspace;
  delete meta.workspace;
  evaluate(meta, fs.readFileSync(designFile, 'utf8'));
  if (workspace && workspace.includes(`advisor-${runId}-`)) fs.rmSync(workspace, { recursive: true, force: true });
  process.exit(0);
}

fs.writeFileSync(path.join(outDir, 'prompt.md'), prompt);

// ---- isolated workspace -----------------------------------------------------
const workRoot = opt('--workspace-root', os.tmpdir());
fs.mkdirSync(workRoot, { recursive: true });
const work = fs.mkdtempSync(path.join(workRoot, `advisor-${runId}-`));
if (mode === 'grounded') {
  fs.cpSync(sourceDir, path.join(work, 'force-app'), { recursive: true });
  fs.writeFileSync(path.join(work, 'sfdx-project.json'), JSON.stringify({ packageDirectories: [{ path: 'force-app', default: true }], sourceApiVersion: '62.0' }, null, 2));
}

const meta = {
  runId,
  harness,
  requirement: req.facts.id,
  requirementFile: path.relative(repoRoot, reqFile).split(path.sep).join('/'),
  target: targetLabel,
  mode,
  modelRequested: model || '(default)',
  promptChars: prompt.length,
  promptSha256: crypto.createHash('sha256').update(prompt).digest('hex'),
  startedAt: new Date().toISOString(),
};

if (prepareOnly) {
  fs.writeFileSync(path.join(work, 'PROMPT.md'), prompt);
  meta.workspace = work;
  meta.toolsAllowed = mode === 'grounded' ? ['Read/Grep/Glob inside the workspace', 'Write design.md'] : ['Read PROMPT.md', 'Write design.md'];
  fs.writeFileSync(path.join(outDir, 'run.json'), JSON.stringify(meta, null, 2) + '\n');
  console.log(JSON.stringify({ runId, workspace: work, prompt: path.join(work, 'PROMPT.md'), designOut: path.join(outDir, 'design.md') }));
  process.exit(0);
}

const mcpFile = path.join(workRoot, `advisor-${runId}-mcp.json`);
fs.writeFileSync(mcpFile, JSON.stringify({ mcpServers: {} }));

function claudeBin() {
  if (process.env.CLAUDE_BIN) return process.env.CLAUDE_BIN;
  if (process.platform === 'win32') {
    const w = spawnSync('where', ['claude.exe'], { encoding: 'utf8' });
    const first = (w.stdout || '').split(/\r?\n/).find(Boolean);
    if (first) return first.trim();
  }
  return 'claude';
}

const args = [
  '-p',
  '--output-format', 'json',
  '--no-session-persistence',
  '--strict-mcp-config', '--mcp-config', mcpFile,
  '--setting-sources', 'project',
  '--max-turns', String(maxTurns),
];
if (mode === 'grounded') args.push('--tools', 'Read,Grep,Glob', '--allowedTools', 'Read,Grep,Glob');
else args.push('--tools', '');
if (model) args.push('--model', model);
meta.maxTurns = Number(maxTurns);
meta.claudeArgs = args.map((a) => (a === mcpFile ? '<empty-mcp-config>' : a));

if (dryRun) {
  console.log(JSON.stringify(meta, null, 2));
  console.log(`prompt written to ${path.join(outDir, 'prompt.md')} (${prompt.length} chars); workspace ${work}`);
  process.exit(0);
}

console.log(`[${runId}] ${req.facts.id} on ${targetLabel} (${mode}) via claude -p ...`);
// claude refuses to start when CLAUDECODE is set (i.e. when this script itself runs inside Claude Code).
// The child is a separate, non-persistent print-mode process, so drop the marker for it only.
const childEnv = { ...process.env };
delete childEnv.CLAUDECODE;
const t0 = Date.now();
const res = spawnSync(claudeBin(), args, { cwd: work, input: prompt, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, timeout: 30 * 60 * 1000, env: childEnv });
meta.wallClockMs = Date.now() - t0;
meta.exitCode = res.status;
fs.writeFileSync(path.join(outDir, 'claude-stdout.json'), res.stdout || '');
if (res.stderr) fs.writeFileSync(path.join(outDir, 'claude-stderr.txt'), res.stderr);
fs.rmSync(work, { recursive: true, force: true });
fs.rmSync(mcpFile, { force: true });

let out = null;
try {
  out = JSON.parse(res.stdout);
} catch {
  out = null;
}
if (!out || out.is_error) {
  meta.error = out ? `claude returned is_error: ${String(out.result).slice(0, 300)}` : `claude output was not JSON (exit ${res.status}): ${(res.stderr || res.stdout || String(res.error || '')).slice(0, 400)}`;
  if (out) meta.claude = { subtype: out.subtype, duration_ms: out.duration_ms, total_cost_usd: out.total_cost_usd };
  fs.writeFileSync(path.join(outDir, 'run.json'), JSON.stringify(meta, null, 2) + '\n');
  console.error(`[${runId}] FAILED: ${meta.error}`);
  process.exit(1);
}
meta.claude = {
  subtype: out.subtype,
  is_error: out.is_error,
  duration_ms: out.duration_ms,
  duration_api_ms: out.duration_api_ms,
  num_turns: out.num_turns,
  total_cost_usd: out.total_cost_usd,
  usage: out.usage,
  modelUsage: out.modelUsage,
};
meta.modelsUsed = Object.keys(out.modelUsage || {});
const design = (out.result || '').trim();
fs.writeFileSync(path.join(outDir, 'design.md'), design + '\n');
console.log(`[${runId}] claude finished in ${(meta.wallClockMs / 1000).toFixed(0)}s, cost $${out.total_cost_usd?.toFixed(4)}`);
evaluate(meta, design);
