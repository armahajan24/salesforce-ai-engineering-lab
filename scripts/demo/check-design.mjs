#!/usr/bin/env node
// Verifies the flagship design against real metadata, with no org and no model:
//   1. every "existing" component is in the baseline source (nothing invented)
//   2. every "new" component exists in the implementation, and nothing undeclared was built
//   3. every acceptance criterion names a test that exists
import fs from 'node:fs';
import path from 'node:path';
import { LAB_ROOT } from '../../packages/shared/src/config.mjs';
import { buildInventory } from '../../packages/architecture-advisor/src/lib/inventory.mjs';
import { buildDependencyGraph } from '../../packages/architecture-advisor/src/lib/dependencies.mjs';
import { extractManifest, validateDesign } from '../../packages/architecture-advisor/src/lib/validate.mjs';
import { Resolver } from '../../packages/architecture-advisor/src/lib/resolver.mjs';

const at = (...p) => path.join(LAB_ROOT, ...p);
const DESIGN = at('docs', 'architecture', 'service-requests-design.md');
const REQUIREMENT = at('salesforce', 'requirements', 'REQ-101-service-requests.md');
const BASELINE = at('packages', 'headless-ai', 'force-app');
const SOURCE = at('salesforce', 'force-app');

const walk = (dir) => fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.name === 'node_modules' ? [] : e.isDirectory() ? walk(path.join(dir, e.name)) : [path.join(dir, e.name)]));

export function checkDesign() {
  const problems = [];
  const markdown = fs.readFileSync(DESIGN, 'utf8');
  const baseline = buildInventory(BASELINE);
  const report = validateDesign(markdown, baseline, { graph: buildDependencyGraph(baseline, BASELINE) });
  if (!report.metrics.manifestPresent) problems.push('design has no readable advisor-manifest');
  if (report.metrics.hallucinatedExisting) problems.push(`${report.metrics.hallucinatedExisting} "existing" component(s) are not in the baseline`);
  if (report.sections?.missing?.length) problems.push(`missing sections: ${report.sections.missing.join(', ')}`);

  const { manifest } = extractManifest(markdown);
  const components = manifest?.components || [];
  const built = buildInventory(SOURCE);
  const resolver = new Resolver(built);
  const created = components.filter((c) => c.status === 'new');
  for (const c of created) {
    const exists = c.type === 'LightningComponentBundle' ? fs.existsSync(path.join(SOURCE, 'main', 'default', 'lwc', c.name)) : resolver.resolve(c.type, c.name).status === 'found';
    if (!exists) problems.push(`designed but not built: ${c.type} ${c.name}`);
  }
  const declared = new Set(created.map((c) => c.name));
  const names = [...Object.keys(built.apexClasses), ...Object.keys(built.apexTriggers), ...Object.keys(built.flows), ...Object.keys(built.permissionSets)];
  for (const n of names) if (!declared.has(n)) problems.push(`built but not designed: ${n}`);

  const rows = [...fs.readFileSync(REQUIREMENT, 'utf8').matchAll(/^\| (AC-\d+) \|.*\| (.+?) \|$/gm)];
  const testFiles = [...walk(SOURCE), ...walk(at('packages', 'headless-ai', 'app', 'test'))].filter((f) => /Test\.cls$|\.test\.(js|ts)$/.test(f));
  for (const [, id, evidence] of rows) {
    for (const [, ref] of evidence.matchAll(/`([^`]+)`/g)) {
      const [cls, method] = /\.(js|ts)$/.test(ref) ? [null, null] : ref.split('.');
      const file = testFiles.find((f) => path.basename(f) === (cls ? `${cls}.cls` : ref));
      if (!file || (method && !new RegExp(`\\bvoid ${method}\\(`).test(fs.readFileSync(file, 'utf8')))) problems.push(`${id}: test ${ref} does not exist`);
    }
  }
  return {
    ok: problems.length === 0,
    problems,
    existingClaims: components.filter((c) => c.status === 'existing').length,
    inventedComponents: report.metrics.hallucinatedExisting,
    designedAndBuilt: created.length,
    acceptanceCriteria: rows.length,
  };
}

if (process.argv[1] && path.basename(process.argv[1]) === 'check-design.mjs') {
  const r = checkDesign();
  console.log(JSON.stringify(r, null, 2));
  process.exitCode = r.ok ? 0 : 1;
}
