// Impact analysis for a proposed change. Two independent methods are combined:
//   graph : this package's parsed dependency graph (transitive, knows Flow/Apex/permission semantics)
//   text  : the engineering toolkit's reference search (direct, covers LWC, layouts and reports, has line numbers)
// Each component lists the evidence behind it, so a reader can tell a parsed edge from a name match.
import path from 'node:path';
import toolkitImpact from '../../../engineering-toolkit/plugins/sf-ai-toolkit/lib/impact.js';
import { buildInventory } from './inventory.mjs';
import { buildDependencyGraph, dependentsOf, automationOn } from './dependencies.mjs';

const TEXT_TYPES = { Trigger: 'ApexTrigger', Object: 'CustomObject', Field: 'CustomField' };

/** Component name from a source path, e.g. lwc/srmConsole/srmConsole.js -> srmConsole. */
export function componentOf(ref) {
  const p = ref.file.replace(/\\/g, '/');
  const bundle = /\/(?:lwc|aura)\/([^/]+)\//.exec(p);
  if (bundle) return `LightningComponentBundle:${bundle[1]}`;
  const member = /\/objects\/([^/]+)\/(\w+)\/([^/]+?)\.\w+-meta\.xml$/.exec(p);
  if (member) {
    const type = { fields: 'CustomField', validationRules: 'ValidationRule', listViews: 'ListView', recordTypes: 'RecordType' }[member[2]] || member[2];
    return `${type}:${member[1]}.${member[3]}`;
  }
  const base = path.posix.basename(p).replace(/\.(cls|trigger)$/, '').replace(/\.[\w-]+-meta\.xml$/, '').replace(/\.\w+$/, '');
  const type = /\.cls(-meta\.xml)?$/.test(p) ? 'ApexClass' : /\.trigger(-meta\.xml)?$/.test(p) ? 'ApexTrigger' : /\.flow-meta\.xml$/.test(p) ? 'Flow' : /\.permissionset-meta\.xml$/.test(p) ? 'PermissionSet' : TEXT_TYPES[ref.type] || ref.type;
  return `${type}:${base}`;
}

/**
 * @param {string} projectRoot folder with sfdx-project.json
 * @param {string} sourceDir   metadata source inside it
 * @param {string[]} targets   "Object__c", "Object__c.Field__c" or "ApexClass"
 */
export function analyzeChange(projectRoot, sourceDir, targets) {
  const inv = buildInventory(sourceDir);
  const graph = buildDependencyGraph(inv, sourceDir);
  return targets.map((target) => {
    const type = target.includes('.') ? 'CustomField' : inv.apexClasses[target] ? 'ApexClass' : inv.flows[target] ? 'Flow' : 'CustomObject';
    const [objectName, fieldName] = target.split('.');
    const known = type === 'CustomField' ? !!inv.objects[objectName]?.fields?.[fieldName] : type === 'CustomObject' ? !!inv.objects[target] : true;
    const components = new Map();
    const add = (node, evidence) => {
      if (node === `${type}:${target}`) return;
      if (!components.has(node)) components.set(node, { component: node, hops: null, evidence: [] });
      const c = components.get(node);
      if (evidence.hops && (c.hops === null || evidence.hops < c.hops)) c.hops = evidence.hops;
      c.evidence.push(evidence.text);
    };
    for (const d of dependentsOf(graph, `${type}:${target}`)) add(d.node, { hops: d.hops, text: `graph (${d.hops} hop${d.hops > 1 ? 's' : ''})` });
    const text = toolkitImpact.analyzeImpact(projectRoot, target);
    for (const ref of text.references) add(componentOf(ref), { hops: 1, text: `text ${ref.file}:${ref.line} (${ref.confidence})` });
    const list = [...components.values()].sort((a, b) => a.hops - b.hops || a.component.localeCompare(b.component));
    return {
      target,
      type,
      exists: known,
      risk: text.risk,
      components: list,
      foundByBoth: list.filter((c) => c.evidence.some((e) => e.startsWith('graph')) && c.evidence.some((e) => e.startsWith('text'))).length,
      automation: inv.objects[objectName] ? automationOn(inv, objectName) : null,
      blindSpots: text.blindSpots,
    };
  });
}

export function renderImpact(results) {
  return results
    .map((r) => {
      const rows = r.components.map((c) => `| ${c.component} | ${c.hops} | ${[...new Set(c.evidence.map((e) => e.split(' ')[0]))].join(' + ')} | ${c.evidence.length} |`);
      return `### ${r.target}\n\nRisk if removed or renamed: **${r.risk}**. ${r.exists ? '' : 'Not found in the scanned source: treat as new or org-only. '}${r.components.length} dependent component(s), ${r.foundByBoth} confirmed by both methods.\n\n| Component | Hops | Found by | References |\n|---|---|---|---|\n${rows.join('\n')}\n`;
    })
    .join('\n');
}
