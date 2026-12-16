// Renders an inventory and dependency graph as compact Markdown.
// This is the "discovery context" handed to the advisor in grounded mode.

import { counts } from './inventory.mjs';
import { automationOn } from './dependencies.mjs';

export function renderInventoryMarkdown(inv, graph) {
  const L = [];
  const c = counts(inv);
  L.push(`# Metadata inventory: ${inv.source}`, '');
  L.push('Counts: ' + Object.entries(c).map(([k, v]) => `${k}=${v}`).join(', '), '');

  L.push('## Objects with custom fields or org-specific configuration', '');
  for (const [name, o] of Object.entries(inv.objects)) {
    const custom = Object.entries(o.fields).filter(([, f]) => f.origin === 'source');
    const vrs = Object.keys(o.validationRules || {});
    if (o.kind === 'standard' && !custom.length && !vrs.length) continue;
    L.push(`### ${name} (${o.kind}${o.sharingModel ? `, OWD ${o.sharingModel}` : ''})`);
    for (const [fn, f] of custom) {
      const extra = [f.referenceTo ? `-> ${f.referenceTo.join('/')}` : '', f.values ? `values: ${f.values.join(', ')}` : '', f.formula ? `formula: ${f.formula}` : '']
        .filter(Boolean)
        .join('; ');
      L.push(`- ${name}.${fn}: ${f.type}${extra ? ` (${extra})` : ''}`);
    }
    for (const vr of vrs) L.push(`- validation rule ${vr}: ${o.validationRules[vr].formula}`);
    L.push('');
  }
  const std = Object.entries(inv.objects).filter(([, o]) => o.kind === 'standard').map(([n]) => n);
  L.push(`Standard objects known to this snapshot (standard fields available): ${std.join(', ')}`, '');

  L.push('## Apex classes', '');
  for (const [name, a] of Object.entries(inv.apexClasses)) {
    const tags = [a.sharing + ' sharing', a.extends && `extends ${a.extends}`, a.implements.length && `implements ${a.implements.join(', ')}`, a.isTest && 'test', a.invocable && 'invocable', a.restResource && 'REST resource', a.callouts.length && `callouts: ${a.callouts.join(', ')}`]
      .filter(Boolean)
      .join('; ');
    L.push(`- ${name} (${tags}) methods: ${a.methods.join(', ') || '-'}`);
  }
  L.push('', '## Apex triggers', '');
  for (const [name, t] of Object.entries(inv.apexTriggers)) L.push(`- ${name} on ${t.object} (${t.events.join(', ')})`);
  if (!Object.keys(inv.apexTriggers).length) L.push('- none');

  L.push('', '## Flows', '');
  for (const [name, f] of Object.entries(inv.flows)) {
    const bits = [f.processType, f.status, f.triggerType && `${f.triggerType}${f.recordTriggerType ? '/' + f.recordTriggerType : ''} on ${f.object}`, f.triggerOrder != null && `order ${f.triggerOrder}`, f.apexActions.length && `apex actions: ${f.apexActions.join(', ')}`, f.subflows.length && `subflows: ${f.subflows.join(', ')}`]
      .filter(Boolean)
      .join('; ');
    L.push(`- ${name} (${bits}) touches: ${f.fields.join(', ') || f.objects.join(', ')}`);
  }
  if (!Object.keys(inv.flows).length) L.push('- none');

  L.push('', '## Permission sets', '');
  for (const [name, p] of Object.entries(inv.permissionSets)) {
    const editable = Object.entries(p.fields).filter(([, v]) => v.edit).map(([f]) => f);
    const readonly = Object.entries(p.fields).filter(([, v]) => v.read && !v.edit).map(([f]) => f);
    const objs = Object.entries(p.objects).map(([o, v]) => `${o}[${['read', 'create', 'edit', 'delete', 'viewAll', 'modifyAll'].filter((k) => v[k]).join('/')}]`);
    L.push(`- ${name}: objects ${objs.join(', ') || '-'}; edit fields ${editable.join(', ') || '-'}; read-only fields ${readonly.join(', ') || '-'}; classes ${p.classes.join(', ') || '-'}`);
  }
  L.push('', '## Integration and configuration', '');
  for (const [name, n] of Object.entries(inv.namedCredentials)) L.push(`- Named Credential ${name} (${n.type || 'unknown type'}${n.externalCredential ? `, external credential ${n.externalCredential}` : ''})`);
  if (inv.customMetadataRecords.length) L.push(`- Custom metadata records: ${inv.customMetadataRecords.join(', ')}`);
  if (inv.lwc.length) L.push(`- LWC bundles: ${inv.lwc.join(', ')}`);

  const automated = Object.keys(inv.objects).filter((o) => {
    const a = automationOn(inv, o);
    return a.triggers.length || a.flows.length;
  });
  if (automated.length) {
    L.push('', '## Automation per object (order-of-execution relevant)', '');
    for (const o of automated) {
      const a = automationOn(inv, o);
      L.push(`- ${o}: triggers [${a.triggers.map((t) => t.name).join(', ')}]; flows [${a.flows.map((f) => `${f.name} ${f.triggerType}${f.triggerOrder != null ? ' #' + f.triggerOrder : ''}`).join(', ')}]; validation rules [${a.validationRules.join(', ')}]`);
    }
  }
  if (graph) {
    L.push('', '## Static dependencies (a depends on b)', '');
    const interesting = graph.edges.filter((e) => !e.from.startsWith('CustomField:') && !e.from.startsWith('PermissionSet:'));
    for (const e of interesting) L.push(`- ${e.from} -> ${e.to}`);
  }
  return L.join('\n') + '\n';
}
