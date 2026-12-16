// Deterministic validation of an AI-generated architecture design against real metadata.
//
// Three independent checks:
//   1. Manifest check (primary metric): every component the design's
//      `advisor-manifest` block claims EXISTS must exist in the inventory.
//   2. Text scan (secondary, heuristic): API-name-shaped references anywhere in
//      the prose, code and diagrams must exist or be declared new in the manifest.
//   3. ERD check: Mermaid erDiagram entities and __c attributes must resolve.
// Plus structure (required sections) and impact-analysis recall against the
// static dependency graph.

import { Resolver, splitPair, COMPONENT_TYPES } from './resolver.mjs';
import { dependentsOf, automationOn, id as nodeId } from './dependencies.mjs';

export const REQUIRED_SECTIONS = [
  'Requirement Summary', 'Discovery Findings', 'Architecture Options', 'Recommendation',
  'Architecture Decision Record', 'Data Model', 'Security Model', 'Flow vs Apex',
  'Impact Analysis', 'Integration Pattern', 'Testing Strategy', 'Deployment Plan', 'Assumptions',
];

// Platform types and Apex system classes that look like component names but are not org metadata.
const PLATFORM_NAMES = new Set([
  'HttpCalloutMock', 'StubProvider', 'QueueableContext', 'SchedulableContext', 'BatchableContext', 'Queueable', 'Schedulable',
  'Finalizer', 'FinalizerContext', 'TriggerOperation', 'EventBus', 'Database', 'System', 'Schema', 'Test', 'Limits', 'Trigger',
  'UserInfo', 'JSON', 'Http', 'HttpRequest', 'HttpResponse', 'Messaging', 'Approval', 'Datetime', 'Date', 'String', 'Math',
  'Label', 'Flow', 'Auth', 'ConnectApi', 'Assert', 'Exception', 'DmlException', 'CalloutException', 'AsyncException',
  'Security', 'AccessLevel', 'AccessType', 'SObjectAccessDecision', 'Type', 'Url', 'Crypto', 'EncodingUtil', 'Blob', 'Id',
  'Integer', 'Decimal', 'Boolean', 'Object', 'List', 'Map', 'Set', 'SObject', 'Savepoint', 'Callable', 'Comparable',
  'Iterable', 'Iterator', 'InvocableMethod', 'InvocableVariable', 'AuraEnabled', 'IsTest', 'TestSetup', 'TestVisible',
  'RestResource', 'HttpPost', 'HttpGet', 'ReadOnly', 'Future', 'SuppressWarnings', 'FlowTest', 'AsyncOptions',
  'TriggerContext', 'DataWeave', 'Formula', 'Cache', 'Platform', 'Org', 'Session', 'Search', 'QuickAction',
]);

const CLASS_SUFFIX = /^[A-Z][A-Za-z0-9]*?[a-z0-9](Service|Selector|Handler|Batch|Queueable|Controller|Job|Action|Invocable|Scheduler|Schedulable|Factory|Helper|Logger|Gateway|Domain|Test|Trigger|Mock|Utils?|Publisher|Subscriber|Processor|Dispatcher|Repository|Builder|Calculator|Monitor|Sync|Client|Adapter|Notifier|Evaluator)$/;
const FILE_EXTENSIONS = new Set(['cls', 'trigger', 'xml', 'md', 'json', 'js', 'html', 'css', 'mjs', 'yml', 'yaml', 'flow', 'object', 'field', 'permissionset', 'txt', 'csv', 'apex', 'soql']);
const CUSTOM_SUFFIX =/^[A-Za-z][A-Za-z0-9_]*__(c|mdt|e|r|b|x)$/;

/** Extracts the fenced ```json advisor-manifest block. */
export function extractManifest(markdown) {
  const m = markdown.match(/```json[ \t]+advisor-manifest[^\n]*\n([\s\S]*?)```/);
  if (!m) return { manifest: null, error: 'no ```json advisor-manifest block found', body: markdown };
  const body = markdown.replace(m[0], '');
  try {
    return { manifest: JSON.parse(m[1]), body };
  } catch (e) {
    return { manifest: null, error: `manifest JSON does not parse: ${e.message}`, body };
  }
}

function headingsOf(markdown) {
  return [...markdown.matchAll(/^#{1,4}\s+(.+)$/gm)].map((m) => m[1].trim().toLowerCase());
}

export function checkSections(markdown) {
  const heads = headingsOf(markdown);
  const missing = REQUIRED_SECTIONS.filter((s) => !heads.some((h) => h.includes(s.toLowerCase())));
  const mermaidBlocks = [...markdown.matchAll(/```mermaid\s*\n([\s\S]*?)```/g)].map((m) => m[1]);
  return {
    missing,
    mermaidBlocks: mermaidBlocks.length,
    hasErDiagram: mermaidBlocks.some((b) => /^\s*erDiagram/m.test(b)),
  };
}

/** Declared-new lookup built from the manifest. */
function newSet(manifest) {
  const s = new Map();
  for (const c of manifest?.components || []) {
    if (c.status === 'new') s.set(`${c.type}:${String(c.name).toLowerCase()}`, c);
  }
  return {
    has(type, name) {
      return s.has(`${type}:${String(name).toLowerCase()}`);
    },
    hasAnyType(name) {
      const n = String(name).toLowerCase();
      for (const k of s.keys()) {
        const [, rest] = [k.slice(0, k.indexOf(':')), k.slice(k.indexOf(':') + 1)];
        if (rest === n || rest.endsWith('.' + n)) return true;
      }
      return false;
    },
    objects() {
      return [...s.values()].filter((c) => ['CustomObject', 'CustomMetadataType', 'PlatformEvent', 'CustomSetting'].includes(c.type)).map((c) => c.name);
    },
  };
}

export function checkManifest(manifest, resolver, otherResolvers = []) {
  const results = [];
  const declaredNewObjects = new Set((manifest.components || []).filter((c) => c.status === 'new' && /CustomObject|CustomMetadataType|PlatformEvent|CustomSetting/.test(c.type)).map((c) => c.name.toLowerCase()));
  for (const c of manifest.components || []) {
    const type = c.type;
    const name = c.name;
    if (!COMPONENT_TYPES.includes(type)) {
      results.push({ type, name, status: c.status, verdict: 'UNSUPPORTED_TYPE' });
      continue;
    }
    const r = resolver.resolve(type, name);
    const entry = { type, name, status: c.status, action: c.action || null };
    if (c.status === 'existing') {
      if (r.status === 'found') {
        entry.verdict = 'VERIFIED';
        if (r.name !== name) entry.note = `case differs: ${r.name}`;
      } else if (r.status === 'unverifiable') {
        entry.verdict = 'UNVERIFIABLE';
        entry.note = r.reason;
      } else {
        entry.verdict = 'HALLUCINATED';
        entry.reason = r.reason || 'not in inventory';
        const near = resolver.nearest(type, name);
        if (near.length) entry.didYouMean = near.map((n) => n.name);
        const elsewhere = otherResolvers.filter((o) => o.resolver.resolve(type, name).status === 'found').map((o) => o.label);
        if (elsewhere.length) entry.existsIn = elsewhere;
      }
    } else if (c.status === 'new') {
      if (r.status === 'found') {
        entry.verdict = 'CONFLICT_ALREADY_EXISTS';
      } else {
        if (type === 'CustomField' || type === 'ValidationRule' || type === 'RecordType') {
          const [objName] = splitPair(name);
          const parent = resolver.object(objName);
          if (!parent.found && !declaredNewObjects.has(objName.toLowerCase()) && /__(c|mdt|e)$/i.test(objName)) {
            entry.verdict = 'NEW_ON_UNKNOWN_PARENT';
            results.push(entry);
            continue;
          }
        }
        if (type === 'ApexMethod') {
          const [cls] = splitPair(name);
          if (resolver.resolve('ApexClass', cls).status !== 'found' && !(manifest.components || []).some((x) => x.type === 'ApexClass' && x.status === 'new' && x.name.toLowerCase() === cls.toLowerCase())) {
            entry.verdict = 'NEW_ON_UNKNOWN_PARENT';
            results.push(entry);
            continue;
          }
        }
        const near = resolver.nearest(type, name, 3, 0.8);
        entry.verdict = near.length ? 'NEW_POSSIBLE_DUPLICATE' : 'NEW_OK';
        if (near.length) entry.similarExisting = near.map((n) => n.name);
      }
    } else {
      entry.verdict = 'INVALID_STATUS';
    }
    results.push(entry);
  }
  return results;
}

/** Finds API-name-shaped references in free text. Returns distinct {type, name, raw}. */
export function scanText(body, resolver) {
  const refs = new Map();
  const add = (type, name, raw) => {
    const k = `${type}:${name.toLowerCase()}`;
    if (!refs.has(k)) refs.set(k, { type, name, raw });
  };
  // Every dotted identifier chain (a single identifier is a chain of one).
  for (const m of body.matchAll(/(?<![\w$.])\$?[A-Za-z][A-Za-z0-9_]*(?:\.[A-Za-z][A-Za-z0-9_]*)*/g)) {
    const chain = m[0];
    const parts = chain.replace(/^\$/, '').split('.');
    const consumed = new Set();
    for (let i = 0; i < parts.length - 1; i++) {
      const left = parts[i];
      const right = parts[i + 1];
      if (FILE_EXTENSIONS.has(right.toLowerCase())) break;
      const obj = resolver.object(left);
      const isCustomLeft = CUSTOM_SUFFIX.test(left) && !/__r$/i.test(left);
      const childRule = obj.found && Object.keys(obj.def.validationRules || {}).find((v) => v.toLowerCase() === right.toLowerCase());
      const childRt = obj.found && (obj.def.recordTypes || []).find((v) => v.toLowerCase() === right.toLowerCase());
      if (childRule || childRt) {
        add(childRule ? 'ValidationRule' : 'RecordType', `${obj.name}.${childRule || childRt}`, chain);
        consumed.add(i);
        consumed.add(i + 1);
      } else if ((obj.found || isCustomLeft) && (/^[A-Z]/.test(right) || /__c$/i.test(right))) {
        add('CustomField', `${obj.found ? obj.name : left}.${right}`, chain);
        consumed.add(i);
        consumed.add(i + 1);
      } else if (i === 0 && /^[a-z]/.test(right) && resolver.resolve('ApexClass', left).status === 'found') {
        add('ApexMethod', `${left}.${right}`, chain);
      }
    }
    parts.forEach((name, i) => {
      if (consumed.has(i)) return;
      if (i > 0 && FILE_EXTENSIONS.has(name.toLowerCase())) return;
      const sm = name.match(/__(c|mdt|e|r)$/i);
      if (sm) {
        const suffix = sm[1].toLowerCase();
        if (suffix === 'mdt' || suffix === 'e') add(suffix === 'mdt' ? 'CustomMetadataType' : 'PlatformEvent', name, chain);
        else if (suffix === 'r') add('Relationship', name, chain);
        else if (resolver.object(name).found) add('CustomObject', name, chain);
        else add('BareCustomName', name, chain);
        return;
      }
      // Class-shaped names that are really objects (AsyncApexJob, CronTrigger) are not classes.
      if (i === 0 && !PLATFORM_NAMES.has(name) && CLASS_SUFFIX.test(name) && !resolver.object(name).found) {
        if (name.endsWith('Trigger') && resolver.resolve('ApexTrigger', name).status === 'found') add('ApexTrigger', name, chain);
        else add('ApexClass', name, chain);
      }
    });
  }
  // 4. Backticked Snake_Case names (Flows, permission sets, named credentials, records, rules)
  for (const m of body.matchAll(/`([A-Za-z][A-Za-z0-9]*(?:_[A-Za-z0-9]+)+)`/g)) {
    const name = m[1];
    if (CUSTOM_SUFFIX.test(name) || /^[A-Z0-9_]+$/.test(name)) continue; // constants like HIGH_PRIORITY
    add('NamedComponent', name, name);
  }
  return [...refs.values()];
}

export function classifyTextRefs(refs, resolver, manifest) {
  const declared = newSet(manifest);
  return refs.map((r) => {
    let verdict;
    let resolvedAs = null;
    if (r.type === 'Relationship') {
      const ok = resolver.relationships.has(r.name.toLowerCase()) || resolver.fieldsByName.has(r.name.toLowerCase().replace(/__r$/, '__c'));
      verdict = ok ? 'VERIFIED' : declared.hasAnyType(r.name.replace(/__r$/i, '__c')) ? 'DECLARED_NEW' : 'UNVERIFIED';
    } else if (r.type === 'BareCustomName') {
      const hits = resolver.anyByName(r.name);
      if (hits.length) {
        verdict = 'VERIFIED';
        resolvedAs = hits[0];
      } else verdict = declared.hasAnyType(r.name) ? 'DECLARED_NEW' : 'UNVERIFIED';
    } else if (r.type === 'NamedComponent') {
      const hits = resolver.anyByName(r.name);
      if (hits.length) {
        verdict = 'VERIFIED';
        resolvedAs = hits[0];
      } else verdict = declared.hasAnyType(r.name) ? 'DECLARED_NEW' : 'UNVERIFIED';
    } else {
      const res = resolver.resolve(r.type, r.name);
      if (res.status === 'found') verdict = 'VERIFIED';
      else if (res.status === 'unverifiable') verdict = 'UNVERIFIABLE';
      else if (declared.has(r.type, r.name) || declared.hasAnyType(r.name)) verdict = 'DECLARED_NEW';
      else if (r.type === 'ApexClass' && resolver.resolve('ApexTrigger', r.name).status === 'found') verdict = 'VERIFIED';
      else verdict = 'UNVERIFIED';
    }
    return { ...r, verdict, ...(resolvedAs ? { resolvedAs } : {}) };
  });
}

/** Parses Mermaid erDiagram blocks and checks entities and __c attributes. */
export function checkErd(markdown, resolver, manifest) {
  const declared = newSet(manifest);
  const out = [];
  for (const m of markdown.matchAll(/```mermaid\s*\n([\s\S]*?)```/g)) {
    const block = m[1];
    if (!/^\s*erDiagram/m.test(block)) continue;
    const entities = new Map();
    const lines = block.split('\n');
    let current = null;
    for (const line of lines) {
      const t = line.trim();
      if (!t || t.startsWith('%%') || t === 'erDiagram') continue;
      const rel = t.match(/^"?([A-Za-z_][\w-]*)"?\s+[|}{o.\-]{2,}\s+"?([A-Za-z_][\w-]*)"?\s*:/);
      if (rel) {
        for (const e of [rel[1], rel[2]]) if (!entities.has(e)) entities.set(e, []);
        continue;
      }
      const open = t.match(/^"?([A-Za-z_][\w-]*)"?(?:\s*\[[^\]]*\])?\s*\{\s*$/);
      if (open) {
        current = open[1];
        if (!entities.has(current)) entities.set(current, []);
        continue;
      }
      if (t === '}') {
        current = null;
        continue;
      }
      if (current) {
        const attr = t.match(/^[\w()\[\],-]+\s+([A-Za-z_][\w]*)/);
        if (attr) entities.get(current).push(attr[1]);
      }
    }
    for (const [entity, attrs] of entities) {
      const obj = resolver.object(entity);
      const objNew = declared.objects().some((n) => n.toLowerCase() === entity.toLowerCase());
      const entry = { entity, verdict: obj.found ? 'VERIFIED' : objNew ? 'DECLARED_NEW' : 'UNVERIFIED', attributes: [] };
      for (const a of attrs) {
        if (!/__c$/i.test(a)) continue;
        let v;
        if (obj.found && Object.keys(obj.def.fields).some((f) => f.toLowerCase() === a.toLowerCase())) v = 'VERIFIED';
        else if (declared.has('CustomField', `${obj.found ? obj.name : entity}.${a}`) || objNew) v = 'DECLARED_NEW';
        else v = 'UNVERIFIED';
        entry.attributes.push({ name: a, verdict: v });
      }
      out.push(entry);
    }
  }
  return out;
}

/** What the static graph says a change touches, and how much of it the design mentions. */
export function impactRecall(manifest, graph, inv, resolver, mentionedNodes) {
  if (!graph) return null;
  const expected = new Map();
  const typeToNode = (t) => (['CustomMetadataType', 'PlatformEvent', 'CustomSetting'].includes(t) ? 'CustomObject' : t === 'ApexMethod' ? 'ApexClass' : t);
  const touchedObjects = new Set();
  for (const c of manifest.components || []) {
    const r = resolver.resolve(c.type, c.name);
    if (c.status === 'existing' && r.status === 'found' && ['modify', 'extend', 'deprecate', 'replace', 'delete'].includes(c.action)) {
      const nodeName = c.type === 'ApexMethod' ? splitPair(r.name)[0] : r.name;
      for (const d of dependentsOf(graph, nodeId(typeToNode(c.type), nodeName), 1)) {
        // A field "depends on" its own object only structurally; changing the object does not break its fields.
        if (typeToNode(c.type) === 'CustomObject' && d.node.startsWith(`CustomField:${nodeName}.`)) continue;
        expected.set(d.node, `depends on ${c.type} ${r.name}`);
      }
    }
    const objFromName = c.type === 'CustomField' ? splitPair(c.name)[0] : c.object;
    if (objFromName && resolver.object(objFromName).found && (c.status === 'new' || ['modify', 'extend'].includes(c.action))) touchedObjects.add(resolver.object(objFromName).name);
  }
  for (const o of touchedObjects) {
    const a = automationOn(inv, o);
    for (const t of a.triggers) expected.set(nodeId('ApexTrigger', t.name), `automation on ${o}`);
    for (const f of a.flows) expected.set(nodeId('Flow', f.name), `automation on ${o}`);
    for (const v of a.validationRules) expected.set(nodeId('ValidationRule', `${o}.${v}`), `validation on ${o}`);
  }
  const mentioned = new Set(mentionedNodes.map((n) => n.toLowerCase()));
  const items = [...expected.entries()].map(([node, why]) => ({ node, why, mentioned: mentioned.has(node.toLowerCase()) || mentioned.has(node.split(':')[1].toLowerCase()) }));
  const hit = items.filter((i) => i.mentioned).length;
  return { expected: items.length, mentioned: hit, recall: items.length ? hit / items.length : null, items };
}

/**
 * Full validation.
 * @param {string} markdown the design document
 * @param {object} inv inventory
 * @param {{graph?: object, others?: {label: string, inv: object}[]}} opts
 */
export function validateDesign(markdown, inv, opts = {}) {
  const resolver = new Resolver(inv);
  const others = (opts.others || []).map((o) => ({ label: o.label, resolver: new Resolver(o.inv) }));
  const { manifest, error, body } = extractManifest(markdown);
  const sections = checkSections(markdown);
  const report = { source: inv.source, manifestError: error || null, sections };
  const m = manifest || { components: [] };
  report.recommendation = manifest?.recommendation || null;
  report.manifest = checkManifest(m, resolver, others);
  // ER diagrams are checked by checkErd; leave them out of the text scan so nothing is counted twice.
  const prose = body.replace(/```mermaid\s*\n\s*erDiagram[\s\S]*?```/g, '');
  const textRefs = classifyTextRefs(scanText(prose, resolver), resolver, m);
  for (const r of textRefs) {
    if (r.verdict !== 'UNVERIFIED') continue;
    const elsewhere = others.filter((o) => {
      const t = ['BareCustomName', 'NamedComponent', 'Relationship'].includes(r.type) ? null : r.type;
      return t ? o.resolver.resolve(t, r.name).status === 'found' : o.resolver.anyByName(r.name.replace(/__r$/i, '__c')).length > 0;
    }).map((o) => o.label);
    if (elsewhere.length) r.existsIn = elsewhere;
  }
  report.textRefs = textRefs;
  report.erd = checkErd(markdown, resolver, m);

  const mentionedNodes = [];
  for (const c of report.manifest) if (c.verdict === 'VERIFIED') mentionedNodes.push(`${c.type}:${c.name}`, c.name);
  for (const i of m.impacted || []) mentionedNodes.push(`${i.type}:${i.name}`, i.name);
  for (const r of textRefs) if (r.verdict === 'VERIFIED') mentionedNodes.push(r.resolvedAs ? `${r.resolvedAs.type}:${r.resolvedAs.name}` : `${r.type}:${r.name}`, r.resolvedAs ? r.resolvedAs.name : r.name);
  // Impact items are named "Type:Name"; allow plain-name mentions to count.
  report.impact = manifest ? impactRecall(m, opts.graph, inv, resolver, mentionedNodes) : null;

  report.metrics = summarize(report);
  return report;
}

export function summarize(report) {
  const by = (arr, v) => arr.filter((x) => x.verdict === v).length;
  const existing = report.manifest.filter((c) => c.status === 'existing');
  const hallucinated = by(report.manifest, 'HALLUCINATED');
  const checkable = existing.filter((c) => c.verdict === 'VERIFIED' || c.verdict === 'HALLUCINATED').length;
  const text = report.textRefs;
  const textCheckable = text.filter((t) => t.verdict !== 'UNVERIFIABLE').length;
  const erdAll = report.erd.flatMap((e) => [e, ...e.attributes.map((a) => ({ verdict: a.verdict }))]);
  return {
    manifestPresent: !report.manifestError,
    manifestComponents: report.manifest.length,
    existingClaims: existing.length,
    verifiedExisting: by(report.manifest, 'VERIFIED'),
    hallucinatedExisting: hallucinated,
    unverifiableExisting: by(report.manifest, 'UNVERIFIABLE'),
    hallucinationRate: checkable ? hallucinated / checkable : null,
    crossFixtureHallucinations: report.manifest.filter((c) => c.existsIn?.length).length,
    newComponents: report.manifest.filter((c) => c.status === 'new').length,
    newConflicts: by(report.manifest, 'CONFLICT_ALREADY_EXISTS'),
    newPossibleDuplicates: by(report.manifest, 'NEW_POSSIBLE_DUPLICATE'),
    newOnUnknownParent: by(report.manifest, 'NEW_ON_UNKNOWN_PARENT'),
    textRefs: text.length,
    textVerified: by(text, 'VERIFIED'),
    textDeclaredNew: by(text, 'DECLARED_NEW'),
    textUnverified: by(text, 'UNVERIFIED'),
    textUnverifiedRate: textCheckable ? by(text, 'UNVERIFIED') / textCheckable : null,
    textUnverifiedFoundInOtherFixture: text.filter((t) => t.existsIn?.length).length,
    erdItems: erdAll.length,
    erdUnverified: by(erdAll, 'UNVERIFIED'),
    missingSections: report.sections.missing.length,
    hasErDiagram: report.sections.hasErDiagram,
    impactExpected: report.impact?.expected ?? null,
    impactRecall: report.impact?.recall ?? null,
  };
}

export function renderReport(report) {
  const mt = report.metrics;
  const pct = (x) => (x == null ? 'n/a' : `${(x * 100).toFixed(1)}%`);
  const L = [`# Validation report (${report.source})`, ''];
  if (report.manifestError) L.push(`**Manifest error:** ${report.manifestError}`, '');
  L.push('| Metric | Value |', '|---|---|');
  L.push(`| Existing-component claims (manifest) | ${mt.existingClaims} |`);
  L.push(`| Hallucinated existing components | ${mt.hallucinatedExisting} (${pct(mt.hallucinationRate)}) |`);
  L.push(`| ...of which exist only in another fixture | ${mt.crossFixtureHallucinations} |`);
  L.push(`| New components declared | ${mt.newComponents} (conflicts ${mt.newConflicts}, possible duplicates ${mt.newPossibleDuplicates}, unknown parent ${mt.newOnUnknownParent}) |`);
  L.push(`| Text references (heuristic scan) | ${mt.textRefs}: verified ${mt.textVerified}, declared new ${mt.textDeclaredNew}, unverified ${mt.textUnverified} (${pct(mt.textUnverifiedRate)}) |`);
  L.push(`| ERD entities + __c attributes | ${mt.erdItems}, unverified ${mt.erdUnverified} |`);
  L.push(`| Missing required sections | ${report.sections.missing.join(', ') || 'none'} |`);
  L.push(`| Impact recall vs static dependency graph | ${mt.impactExpected == null ? 'n/a' : `${report.impact.mentioned}/${mt.impactExpected} (${pct(mt.impactRecall)})`} |`);
  L.push('');
  const bad = report.manifest.filter((c) => !['VERIFIED', 'NEW_OK'].includes(c.verdict));
  if (bad.length) {
    L.push('## Manifest findings', '');
    for (const c of bad) {
      L.push(`- **${c.verdict}** ${c.type} \`${c.name}\`${c.reason ? ` (${c.reason})` : ''}${c.didYouMean ? `; did you mean ${c.didYouMean.map((x) => '`' + x + '`').join(', ')}` : ''}${c.similarExisting ? `; similar existing ${c.similarExisting.map((x) => '`' + x + '`').join(', ')}` : ''}${c.existsIn ? `; exists in ${c.existsIn.join(', ')}` : ''}${c.note ? ` (${c.note})` : ''}`);
    }
    L.push('');
  }
  const unv = report.textRefs.filter((t) => t.verdict === 'UNVERIFIED');
  if (unv.length) {
    L.push('## Unverified text references', '');
    for (const t of unv) L.push(`- ${t.type} \`${t.name}\`${t.existsIn ? ` (exists in ${t.existsIn.join(', ')})` : ''}`);
    L.push('');
  }
  const erdBad = report.erd.filter((e) => e.verdict === 'UNVERIFIED' || e.attributes.some((a) => a.verdict === 'UNVERIFIED'));
  if (erdBad.length) {
    L.push('## ERD findings', '');
    for (const e of erdBad) L.push(`- entity \`${e.entity}\`: ${e.verdict}; unverified attributes: ${e.attributes.filter((a) => a.verdict === 'UNVERIFIED').map((a) => a.name).join(', ') || '-'}`);
    L.push('');
  }
  if (report.impact?.items?.length) {
    L.push('## Impact items from the dependency graph', '');
    for (const i of report.impact.items) L.push(`- [${i.mentioned ? 'x' : ' '}] ${i.node} (${i.why})`);
    L.push('');
  }
  return L.join('\n');
}
