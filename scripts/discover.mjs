#!/usr/bin/env node
// Discovery: build inventory + dependency graph for a local source folder, or
// for an approved org through read-only retrieve + Tooling API queries.
//
//   node scripts/discover.mjs --source fixtures/apex-heavy-org --out .tmp/apex
//   node scripts/discover.mjs --target-org <approved-alias> --manifest manifest/org-discovery.xml --out .org-snapshots/<alias>

import fs from 'node:fs';
import path from 'node:path';
import { buildInventory, counts } from '../src/lib/inventory.mjs';
import { buildDependencyGraph } from '../src/lib/dependencies.mjs';
import { renderInventoryMarkdown } from '../src/lib/render.mjs';
import { sfJson } from '../src/lib/sf.mjs';

function arg(name, def = null) {
  const i = process.argv.indexOf(name);
  return i >= 0 ? process.argv[i + 1] : def;
}

const source = arg('--source');
const org = arg('--target-org');
const out = arg('--out');
if ((!source && !org) || !out) {
  console.error('Usage: discover.mjs (--source <dir> | --target-org <alias> --manifest <package.xml>) --out <dir>');
  process.exit(1);
}
fs.mkdirSync(out, { recursive: true });
const repoRoot = process.cwd();

let srcDir = source;
const meta = { mode: source ? 'local' : 'org', startedAt: new Date().toISOString() };

if (org) {
  const manifest = arg('--manifest', 'manifest/org-discovery.xml');
  // A throwaway SFDX project so the retrieve never writes into this repo's own source.
  const proj = path.resolve(out, 'project');
  fs.mkdirSync(path.join(proj, 'force-app'), { recursive: true });
  fs.writeFileSync(path.join(proj, 'sfdx-project.json'), JSON.stringify({ packageDirectories: [{ path: 'force-app', default: true }], sourceApiVersion: '62.0' }, null, 2));
  console.log(`[read-only] sf project retrieve start --manifest ${manifest} --target-org ${org}`);
  const r = sfJson(['project', 'retrieve', 'start', '--manifest', path.resolve(manifest), '--target-org', org, '--ignore-conflicts'], { cwd: proj, repoRoot });
  meta.retrievedFiles = (r.files || []).length;
  srcDir = path.join(proj, 'force-app');

  console.log('[read-only] Tooling API: MetadataComponentDependency');
  try {
    const q = "SELECT MetadataComponentName, MetadataComponentType, RefMetadataComponentName, RefMetadataComponentType FROM MetadataComponentDependency WHERE MetadataComponentNamespace = null LIMIT 2000";
    const res = sfJson(['data', 'query', '--use-tooling-api', '--query', q, '--target-org', org], { repoRoot });
    const rows = (res.records || []).map(({ attributes, ...rest }) => rest);
    fs.writeFileSync(path.join(out, 'tooling-dependencies.json'), JSON.stringify(rows, null, 2));
    meta.toolingDependencyRows = rows.length;
  } catch (e) {
    meta.toolingDependencyError = e.message;
    console.log(`  MetadataComponentDependency unavailable: ${e.message}`);
  }
}

const inv = buildInventory(srcDir, { label: org ? `org:${org}` : path.basename(path.resolve(srcDir)) });
const graph = buildDependencyGraph(inv, srcDir);
meta.finishedAt = new Date().toISOString();
meta.counts = counts(inv);
meta.staticEdges = graph.edges.length;

fs.writeFileSync(path.join(out, 'inventory.json'), JSON.stringify(inv, null, 2) + '\n');
fs.writeFileSync(path.join(out, 'dependencies.json'), JSON.stringify(graph, null, 2) + '\n');
fs.writeFileSync(path.join(out, 'inventory.md'), renderInventoryMarkdown(inv, graph));
fs.writeFileSync(path.join(out, 'discovery-meta.json'), JSON.stringify(meta, null, 2) + '\n');
console.log(JSON.stringify(meta.counts), `edges=${graph.edges.length}`, `-> ${out}`);
