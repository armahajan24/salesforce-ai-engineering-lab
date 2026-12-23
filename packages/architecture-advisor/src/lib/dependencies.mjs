// Static dependency graph built from the inventory plus the source files.
// Node ids look like "ApexClass:CaseService" or "CustomField:Case.Escalated__c".
// An edge a -> b means "a depends on b" (changing b may break a).

import fs from 'node:fs';
import path from 'node:path';
import { stripApex } from './inventory.mjs';

export const id = (type, name) => `${type}:${name}`;

function walk(dir, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (['node_modules', '.sfdx', '.sf', '.git'].includes(e.name)) continue;
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, out);
    else out.push(p);
  }
  return out;
}

/** Edges found in Apex code (class or trigger body). */
export function apexEdges(inv, fromId, code, selfName) {
  const edges = new Set();
  const src = stripApex(code);
  const words = new Set(src.match(/\b[A-Za-z_][A-Za-z0-9_]*\b/g) || []);
  for (const cls of Object.keys(inv.apexClasses)) {
    if (cls !== selfName && words.has(cls)) edges.add(id('ApexClass', cls));
  }
  for (const [objName, obj] of Object.entries(inv.objects)) {
    if (words.has(objName)) edges.add(id('CustomObject', objName));
    for (const f of Object.keys(obj.fields)) {
      if (!f.endsWith('__c')) continue;
      if (words.has(f) && (words.has(objName) || src.includes(`${objName}.${f}`))) edges.add(id('CustomField', `${objName}.${f}`));
    }
  }
  for (const nc of Object.keys(inv.namedCredentials)) {
    if (code.includes(`callout:${nc}`)) edges.add(id('NamedCredential', nc));
  }
  return [...edges].map((to) => ({ from: fromId, to }));
}

/**
 * @param {object} inv inventory from buildInventory
 * @param {string} rootDir the same source folder (needed to read Apex bodies)
 */
export function buildDependencyGraph(inv, rootDir) {
  const edges = [];
  const files = walk(rootDir);
  for (const file of files) {
    const base = path.basename(file);
    if (base.endsWith('.cls')) {
      const name = base.slice(0, -4);
      edges.push(...apexEdges(inv, id('ApexClass', name), fs.readFileSync(file, 'utf8'), name));
    } else if (base.endsWith('.trigger')) {
      const name = base.slice(0, -8);
      const t = inv.apexTriggers[name];
      if (!t) continue;
      edges.push({ from: id('ApexTrigger', name), to: id('CustomObject', t.object) });
      edges.push(...apexEdges(inv, id('ApexTrigger', name), fs.readFileSync(file, 'utf8'), name).filter((e) => e.to !== id('CustomObject', t.object)));
    }
  }
  for (const [name, f] of Object.entries(inv.flows)) {
    const from = id('Flow', name);
    for (const o of f.objects) edges.push({ from, to: id('CustomObject', o) });
    for (const fld of f.fields) edges.push({ from, to: id('CustomField', fld) });
    for (const a of f.apexActions) edges.push({ from, to: id('ApexClass', a) });
    for (const s of f.subflows) edges.push({ from, to: id('Flow', s) });
  }
  for (const [name, p] of Object.entries(inv.permissionSets)) {
    const from = id('PermissionSet', name);
    for (const o of Object.keys(p.objects)) edges.push({ from, to: id('CustomObject', o) });
    for (const f of Object.keys(p.fields)) edges.push({ from, to: id('CustomField', f) });
    for (const c of p.classes) edges.push({ from, to: id('ApexClass', c) });
  }
  for (const [objName, o] of Object.entries(inv.objects)) {
    for (const [vrName, vr] of Object.entries(o.validationRules || {})) {
      const from = id('ValidationRule', `${objName}.${vrName}`);
      edges.push({ from, to: id('CustomObject', objName) });
      const tokens = new Set(vr.formula?.match(/\b[A-Za-z_][A-Za-z0-9_]*\b/g) || []);
      for (const f of Object.keys(o.fields)) if (tokens.has(f)) edges.push({ from, to: id('CustomField', `${objName}.${f}`) });
    }
    for (const [fName, f] of Object.entries(o.fields)) {
      if (f.origin !== 'source') continue;
      edges.push({ from: id('CustomField', `${objName}.${fName}`), to: id('CustomObject', objName) });
      for (const r of f.referenceTo || []) edges.push({ from: id('CustomField', `${objName}.${fName}`), to: id('CustomObject', r) });
    }
  }
  const seen = new Set();
  const unique = edges.filter((e) => {
    const k = `${e.from}->${e.to}`;
    if (seen.has(k) || e.from === e.to) return false;
    seen.add(k);
    return true;
  });
  unique.sort((a, b) => (a.from + a.to).localeCompare(b.from + b.to));
  return { edges: unique };
}

/** Components that depend on `target`, directly or up to `depth` hops away. */
export function dependentsOf(graph, target, depth = 2) {
  const reverse = new Map();
  for (const e of graph.edges) {
    if (!reverse.has(e.to)) reverse.set(e.to, []);
    reverse.get(e.to).push(e.from);
  }
  const found = new Map();
  let frontier = [target];
  for (let d = 1; d <= depth; d++) {
    const next = [];
    for (const n of frontier) {
      for (const dep of reverse.get(n) || []) {
        if (dep === target || found.has(dep)) continue;
        found.set(dep, d);
        next.push(dep);
      }
    }
    frontier = next;
  }
  return [...found.entries()].map(([node, hops]) => ({ node, hops })).sort((a, b) => a.hops - b.hops || a.node.localeCompare(b.node));
}

/** Existing automation that fires on an object: triggers, record-triggered and scheduled flows, validation rules. */
export function automationOn(inv, objectName) {
  const triggers = Object.entries(inv.apexTriggers).filter(([, t]) => t.object === objectName).map(([n, t]) => ({ name: n, events: t.events }));
  const flows = Object.entries(inv.flows)
    .filter(([, f]) => f.object === objectName && f.triggerType)
    .map(([n, f]) => ({ name: n, triggerType: f.triggerType, recordTriggerType: f.recordTriggerType, triggerOrder: f.triggerOrder }));
  const validationRules = Object.keys(inv.objects[objectName]?.validationRules || {});
  return { triggers, flows, validationRules };
}
