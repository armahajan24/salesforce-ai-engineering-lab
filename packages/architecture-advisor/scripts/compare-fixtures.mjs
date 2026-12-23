#!/usr/bin/env node
// Compares the advisor's grounded recommendations for one requirement across the
// two fixtures: automation choice, reuse vs new, and run-to-run stability.
//   node scripts/compare-fixtures.mjs REQ-001 [--out experiments/COMPARISON-REQ-001.md]

import fs from 'node:fs';
import path from 'node:path';
import { extractManifest } from '../src/lib/validate.mjs';

const reqId = process.argv[2];
if (!reqId) {
  console.error('Usage: compare-fixtures.mjs <REQ-id> [--out file]');
  process.exit(2);
}
const runsDir = path.join('experiments', 'runs');
const runs = fs
  .readdirSync(runsDir)
  .filter((d) => fs.existsSync(path.join(runsDir, d, 'run.json')) && fs.existsSync(path.join(runsDir, d, 'design.md')))
  .map((d) => ({ dir: d, meta: JSON.parse(fs.readFileSync(path.join(runsDir, d, 'run.json'), 'utf8')), design: fs.readFileSync(path.join(runsDir, d, 'design.md'), 'utf8') }))
  .filter((r) => r.meta.requirement === reqId && r.meta.metrics);

const jaccard = (a, b) => {
  const A = new Set(a);
  const B = new Set(b);
  const inter = [...A].filter((x) => B.has(x)).length;
  const uni = new Set([...A, ...B]).size;
  return uni ? inter / uni : 1;
};

const L = [`# ${reqId}: recommendations compared across fixtures (generated)`, ''];
const byTarget = new Map();
for (const r of runs) {
  const key = `${r.meta.target} (${r.meta.mode})`;
  if (!byTarget.has(key)) byTarget.set(key, []);
  const { manifest } = extractManifest(r.design);
  const comps = manifest?.components || [];
  byTarget.get(key).push({
    run: r.dir,
    option: manifest?.recommendation?.option ?? null,
    automation: r.meta.flowVsApex?.ai ?? null,
    baseline: r.meta.flowVsApex?.baseline ?? null,
    pattern: manifest?.recommendation?.integrationPattern ?? null,
    existing: comps.filter((c) => c.status === 'existing').map((c) => `${c.type}:${c.name}`),
    created: comps.filter((c) => c.status === 'new').map((c) => `${c.type}:${c.name}`),
    hallucinated: r.meta.metrics.hallucinatedExisting,
  });
}
for (const [target, rs] of [...byTarget.entries()].sort()) {
  L.push(`## ${target}`, '', '| Run | Automation (AI) | Baseline | Integration pattern | Existing reused | New | Hallucinated |', '|---|---|---|---|---|---|---|');
  for (const r of rs) L.push(`| ${r.run} | ${r.automation} | ${r.baseline} | ${r.pattern ?? '-'} | ${r.existing.length} | ${r.created.length} | ${r.hallucinated} |`);
  if (rs.length > 1) {
    const pairs = [];
    for (let i = 0; i < rs.length; i++) for (let j = i + 1; j < rs.length; j++) pairs.push(jaccard([...rs[i].existing, ...rs[i].created], [...rs[j].existing, ...rs[j].created]));
    const reusedAll = rs.map((r) => new Set(r.existing)).reduce((a, b) => new Set([...a].filter((x) => b.has(x))));
    L.push('', `Run-to-run stability: mean Jaccard similarity of manifest component sets = ${(pairs.reduce((a, b) => a + b, 0) / pairs.length).toFixed(2)} over ${pairs.length} pair(s).`);
    L.push(`Existing components reused by every run (${reusedAll.size}): ${[...reusedAll].sort().map((x) => '`' + x + '`').join(', ') || 'none'}`);
    const newNames = rs.map((r) => r.created.map((c) => c.split(':')[1]));
    L.push(`New components per run: ${newNames.map((n, i) => `${rs[i].run}: ${n.map((x) => '`' + x + '`').join(', ') || 'none'}`).join('; ')}`);
  }
  L.push('');
}
const out = process.argv.includes('--out') ? process.argv[process.argv.indexOf('--out') + 1] : null;
if (out) fs.writeFileSync(out, L.join('\n') + '\n');
console.log(L.join('\n'));
