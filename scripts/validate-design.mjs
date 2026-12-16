#!/usr/bin/env node
// Validates a generated design against real metadata.
//
//   node scripts/validate-design.mjs design.md --source fixtures/apex-heavy-org
//   node scripts/validate-design.mjs design.md --inventory .org-snapshots/x/inventory.json --dependencies .org-snapshots/x/dependencies.json
//   options: --other flow-heavy-org=fixtures/flow-heavy-org   (cross-fixture contamination check, repeatable)
//            --out <prefix>   writes <prefix>.json and <prefix>.md
//            --fail-on-hallucination   exit 1 if any existing-component claim is not found (CI gate)

import fs from 'node:fs';
import path from 'node:path';
import { buildInventory } from '../src/lib/inventory.mjs';
import { buildDependencyGraph } from '../src/lib/dependencies.mjs';
import { validateDesign, renderReport } from '../src/lib/validate.mjs';

const argv = process.argv.slice(2);
const opt = (n) => {
  const i = argv.indexOf(n);
  return i >= 0 ? argv[i + 1] : null;
};
const all = (n) => argv.flatMap((a, i) => (a === n ? [argv[i + 1]] : []));
const designFile = argv[0];
if (!designFile || designFile.startsWith('--') || (!opt('--source') && !opt('--inventory'))) {
  console.error('Usage: validate-design.mjs <design.md> (--source <dir> | --inventory <json> [--dependencies <json>]) [--other label=dir] [--out prefix] [--fail-on-hallucination]');
  process.exit(2);
}

let inv;
let graph = null;
if (opt('--source')) {
  inv = buildInventory(opt('--source'));
  graph = buildDependencyGraph(inv, opt('--source'));
} else {
  inv = JSON.parse(fs.readFileSync(opt('--inventory'), 'utf8'));
  if (opt('--dependencies')) graph = JSON.parse(fs.readFileSync(opt('--dependencies'), 'utf8'));
}
const others = all('--other').map((spec) => {
  const [label, dir] = spec.split('=');
  return { label, inv: buildInventory(dir) };
});

const report = validateDesign(fs.readFileSync(designFile, 'utf8'), inv, { graph, others });
const md = renderReport(report);
if (opt('--out')) {
  fs.mkdirSync(path.dirname(path.resolve(opt('--out'))), { recursive: true });
  fs.writeFileSync(opt('--out') + '.json', JSON.stringify(report, null, 2) + '\n');
  fs.writeFileSync(opt('--out') + '.md', md);
}
console.log(md);
if (argv.includes('--fail-on-hallucination') && (report.metrics.hallucinatedExisting > 0 || !report.metrics.manifestPresent)) process.exit(1);
