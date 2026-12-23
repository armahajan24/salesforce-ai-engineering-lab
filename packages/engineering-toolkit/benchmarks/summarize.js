#!/usr/bin/env node
'use strict';

/** Build benchmarks/results/summary.md from scores.json. Measured numbers only; no estimates. */

const fs = require('fs');
const path = require('path');

const RESULTS = path.join(__dirname, 'results');
const scoresFile = path.join(RESULTS, 'scores.json');
if (!fs.existsSync(scoresFile)) {
  console.error('No scores.json: the benchmark has not been run and scored, so there is nothing to summarise.');
  console.error('Run benchmarks/run.js, then benchmarks/score.js --org <alias>.');
  process.exit(3);
}
const scores = JSON.parse(fs.readFileSync(scoresFile, 'utf8'));

const mean = (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);
const fmt = (x, d = 2) => (x == null || Number.isNaN(x) ? 'n/a' : Number(x).toFixed(d));
const median = (xs) => {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  return s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2;
};

const groups = {};
for (const s of scores) (groups[`${s.task}|${s.arm}`] = groups[`${s.task}|${s.arm}`] || []).push(s);

const lines = [];
lines.push('# Benchmark results (measured)', '');
lines.push(`Generated from \`benchmarks/results/scores.json\` (${scores.length} runs). Raw stream JSON per run: \`benchmarks/results/raw/\`; per-run summaries: \`runs/\`; produced code: \`outputs/\`; org validation JSON: \`validate/\`.`, '');
const models = [...new Set(scores.map((s) => s.model).filter(Boolean))];
lines.push(`Model(s) reported by the CLI: ${models.map((m) => '`' + m + '`').join(', ') || 'n/a'}.`, '');
lines.push('| task | arm | n | hidden acceptance pass | compiled | own tests pass | HIGH findings (mean) | MEDIUM (mean) | cost USD (mean) | duration s (median) | output tokens (mean) | turns (mean) |');
lines.push('|---|---|---|---|---|---|---|---|---|---|---|---|');
for (const key of Object.keys(groups).sort()) {
  const g = groups[key];
  const [task, arm] = key.split('|');
  const withOrg = g.filter((s) => s.org && !s.org.error);
  const pass = withOrg.filter((s) => s.org.hidden.allPass).length;
  const compiled = withOrg.filter((s) => s.org.compiled).length;
  const ownOk = withOrg.filter((s) => s.org.ownTests.failed === 0 && s.org.ownTests.passed > 0).length;
  lines.push(`| ${task} | ${arm} | ${g.length} | ${withOrg.length ? `${pass}/${withOrg.length}` : 'not run'} | ${withOrg.length ? `${compiled}/${withOrg.length}` : 'not run'} | ${withOrg.length ? `${ownOk}/${withOrg.length}` : 'not run'} | ${fmt(mean(g.map((s) => s.analyzer.HIGH)))} | ${fmt(mean(g.map((s) => s.analyzer.MEDIUM)))} | ${fmt(mean(g.map((s) => s.cost_usd || 0)), 3)} | ${fmt(median(g.map((s) => (s.duration_ms || 0) / 1000)), 0)} | ${fmt(mean(g.map((s) => s.output_tokens || 0)), 0)} | ${fmt(mean(g.map((s) => s.num_turns || 0)), 1)} |`);
}
const byArm = {};
for (const s of scores) (byArm[s.arm] = byArm[s.arm] || []).push(s);
lines.push('', '## Totals per arm', '', '| arm | runs | hidden acceptance pass | runs with 0 HIGH findings | total cost USD | mean cost USD |', '|---|---|---|---|---|---|');
for (const [arm, g] of Object.entries(byArm)) {
  const withOrg = g.filter((s) => s.org && !s.org.error);
  lines.push(`| ${arm} | ${g.length} | ${withOrg.length ? `${withOrg.filter((s) => s.org.hidden.allPass).length}/${withOrg.length}` : 'not run'} | ${g.filter((s) => s.analyzer.HIGH === 0).length}/${g.length} | ${fmt(g.reduce((a, s) => a + (s.cost_usd || 0), 0), 2)} | ${fmt(mean(g.map((s) => s.cost_usd || 0)), 3)} |`);
}
lines.push('', '## Per run', '', '| run | arm | hidden | compiled | HIGH | MEDIUM | rules (MEDIUM+) | skills invoked | toolkit hook events | cost USD | duration s | failures (first) |', '|---|---|---|---|---|---|---|---|---|---|---|---|');
for (const s of [...scores].sort((a, b) => a.runId.localeCompare(b.runId))) {
  const o = s.org || {};
  lines.push(`| ${s.runId} | ${s.arm} | ${o.hidden ? `${o.hidden.passed}/${o.hidden.passed + o.hidden.failed}` : '-'} | ${o.compiled == null ? '-' : o.compiled} | ${s.analyzer.HIGH} | ${s.analyzer.MEDIUM} | ${s.analyzer.rules.join(', ') || '-'} | ${(s.skills_invoked || []).join(', ') || '-'} | ${s.toolkit_hook_events ?? '-'} | ${fmt(s.cost_usd, 3)} | ${fmt((s.duration_ms || 0) / 1000, 0)} | ${((o.compileErrors && o.compileErrors[0]) || (o.failures && o.failures[0]) || '').replace(/\|/g, '/').slice(0, 120)} |`);
}
lines.push('', '## How to read this', '',
  '- n per cell is small (a few runs). Differences of one run are noise; no statistical significance is claimed.',
  '- "hidden acceptance pass" = every method of the task\'s hidden Apex acceptance test passed in a check-only deploy (`sf project deploy validate`, RunSpecifiedTests) against a Developer Edition org. The model never saw these tests.',
  '- Analyzer counts come from this toolkit\'s own analyzer, so the toolkit arm is partly graded by the tool it was given. The org acceptance test is the independent measure.',
  '- Cost is the `total_cost_usd` the CLI reports (computed at API list prices); on a subscription login it is an equivalent figure, not an invoice.');
fs.writeFileSync(path.join(RESULTS, 'summary.md'), lines.join('\n') + '\n');
console.log(lines.slice(0, 20).join('\n'));
