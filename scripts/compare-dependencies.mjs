#!/usr/bin/env node
// Measures how well the static parser (src/lib/dependencies.mjs) agrees with
// Salesforce's own Tooling API MetadataComponentDependency for Apex edges.
//   node scripts/compare-dependencies.mjs .org-snapshots/<alias> [--json out.json] [--names]
// Only counts are printed unless --names is passed (names are org data).

import fs from 'node:fs';
import path from 'node:path';

const dir = process.argv[2];
if (!dir) {
  console.error('Usage: compare-dependencies.mjs <snapshot-dir> [--json out.json] [--names]');
  process.exit(2);
}
const tooling = JSON.parse(fs.readFileSync(path.join(dir, 'tooling-dependencies.json'), 'utf8'));
const graph = JSON.parse(fs.readFileSync(path.join(dir, 'dependencies.json'), 'utf8'));
const inv = JSON.parse(fs.readFileSync(path.join(dir, 'inventory.json'), 'utf8'));

const PAIRS = [
  ['ApexClass', 'ApexClass'],
  ['ApexTrigger', 'ApexClass'],
  ['Flow', 'CustomField'],
];
const result = {};
for (const [from, to] of PAIRS) {
  const tool = new Set(
    tooling
      .filter((r) => r.MetadataComponentType === from && r.RefMetadataComponentType === to)
      .filter((r) => from !== 'ApexClass' || inv.apexClasses[r.MetadataComponentName])
      // For Flows, Tooling returns the label-style name with spaces (seen in a real org): normalize to the API name.
      .map((r) => `${from === 'Flow' ? r.MetadataComponentName.replace(/ /g, '_') : r.MetadataComponentName}->${r.RefMetadataComponentName}`),
  );
  // Tooling names a CustomField without its object ("Tier" style or "Tier__c"); compare on the bare field name.
  const stat = new Set(
    graph.edges
      .filter((e) => e.from.startsWith(from + ':') && e.to.startsWith(to + ':'))
      .map((e) => {
        const a = e.from.slice(from.length + 1);
        let b = e.to.slice(to.length + 1);
        if (to === 'CustomField') b = b.split('.')[1].replace(/__c$/, '');
        return `${a}->${b}`;
      })
      .filter((k) => to !== 'CustomField' || !/->(Id|Name|OwnerId|CreatedDate)$/.test(k)),
  );
  const toolNorm = to === 'CustomField' ? new Set([...tool].map((k) => k.replace(/__c$/, ''))) : tool;
  const both = [...toolNorm].filter((k) => stat.has(k));
  const onlyTool = [...toolNorm].filter((k) => !stat.has(k));
  const onlyStatic = [...stat].filter((k) => !toolNorm.has(k));
  result[`${from}->${to}`] = {
    tooling: toolNorm.size,
    static: stat.size,
    both: both.length,
    recallVsTooling: toolNorm.size ? both.length / toolNorm.size : null,
    precisionVsTooling: stat.size ? both.length / stat.size : null,
    ...(process.argv.includes('--names') ? { onlyTooling: onlyTool, onlyStatic } : {}),
  };
}
console.log(JSON.stringify(result, null, 2));
const ji = process.argv.indexOf('--json');
if (ji > 0) fs.writeFileSync(process.argv[ji + 1], JSON.stringify(result, null, 2) + '\n');
