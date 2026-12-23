// Builds a deterministic inventory of Salesforce metadata from SFDX source format.
// Input: a folder (fixture or `sf project retrieve` output). Output: plain JSON.
// Nothing here talks to an org.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { firstTag, tagValues, blocks } from './xml.mjs';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const SKIP_DIRS = new Set(['node_modules', '.sfdx', '.sf', '.git', '.localdevserver']);

export function loadStandardSchema(file = path.join(REPO_ROOT, 'data', 'standard-schema.json')) {
  if (!fs.existsSync(file)) return { objects: {} };
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}

function walk(dir, out = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (SKIP_DIRS.has(entry.name)) continue;
    const p = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(p, out);
    else out.push(p);
  }
  return out;
}

export function objectKind(name, xml = '') {
  if (name.endsWith('__mdt')) return 'customMetadata';
  if (name.endsWith('__e')) return 'platformEvent';
  if (name.endsWith('__b')) return 'bigObject';
  if (name.endsWith('__x')) return 'external';
  if (name.endsWith('__c')) return /<customSettingsType>/.test(xml) ? 'customSetting' : 'custom';
  return 'standard';
}

/** Fields every object of a kind has without declaring them. */
export function implicitFields(kind) {
  const base = ['Id', 'CreatedDate', 'CreatedById', 'LastModifiedDate', 'LastModifiedById', 'SystemModstamp'];
  switch (kind) {
    case 'custom':
      return [...base, 'Name', 'OwnerId', 'IsDeleted', 'RecordTypeId', 'LastActivityDate', 'LastViewedDate', 'LastReferencedDate'];
    case 'customSetting':
      return [...base, 'Name', 'SetupOwnerId', 'IsDeleted'];
    case 'customMetadata':
      return ['Id', 'DeveloperName', 'MasterLabel', 'Label', 'QualifiedApiName', 'NamespacePrefix', 'Language', 'SystemModstamp'];
    case 'platformEvent':
      return ['ReplayId', 'CreatedDate', 'CreatedById', 'EventUuid'];
    default:
      return base;
  }
}

/** Removes comments and string literals so declarations can be matched. */
export function stripApex(src) {
  return src
    .replace(/\/\*[\s\S]*?\*\//g, ' ')
    .replace(/\/\/[^\n]*/g, ' ')
    .replace(/'(?:\\.|[^'\\])*'/g, "''");
}

const NOT_METHODS = new Set(['if', 'for', 'while', 'switch', 'catch', 'return', 'new', 'when', 'else', 'do', 'try', 'throw']);

export function parseApexClass(name, src) {
  const code = stripApex(src);
  const declIdx = code.search(new RegExp(`\\b(class|interface|enum)\\s+${name}\\b`, 'i'));
  const header = declIdx >= 0 ? code.slice(0, declIdx) : '';
  const declMatch = code.match(new RegExp(`\\b(class|interface|enum)\\s+${name}\\b\\s*(extends\\s+([\\w.]+))?\\s*(implements\\s+([^{]+))?\\{`, 'i'));
  const sharing = (header.match(/\b(with|without|inherited)\s+sharing\b/i) || [])[1]?.toLowerCase() || 'unspecified';
  const methods = new Set();
  // At least one modifier, then a return type, then the name. Test methods often omit the access modifier.
  const methodRe = /\b(?:(?:public|private|protected|global|static|override|virtual|abstract|final|webservice|testmethod)\s+)+([\w.<>,\[\]]+(?:\s*<[^>(]*>)?)\s+(\w+)\s*\(/gi;
  let m;
  while ((m = methodRe.exec(code))) {
    const methodName = m[2];
    if (!NOT_METHODS.has(methodName.toLowerCase())) methods.add(methodName);
  }
  // constructors: public Name(
  const ctorRe = new RegExp(`\\b(?:public|private|protected|global)\\s+${name}\\s*\\(`, 'g');
  if (ctorRe.test(code)) methods.add(name);
  const innerClasses = [...code.matchAll(/\bclass\s+(\w+)/gi)].map((x) => x[1]).filter((n) => n !== name);
  return {
    kind: declMatch ? declMatch[1].toLowerCase() : 'class',
    isTest: /@istest\b/i.test(header),
    sharing,
    extends: declMatch?.[3] || null,
    implements: declMatch?.[5] ? declMatch[5].split(',').map((s) => s.trim().replace(/\s+/g, ' ')).filter(Boolean) : [],
    methods: [...methods].sort(),
    innerClasses: [...new Set(innerClasses)].sort(),
    invocable: /@InvocableMethod\b/i.test(code),
    auraEnabled: /@AuraEnabled\b/i.test(code),
    restResource: /@RestResource\b/i.test(code),
    callouts: [...new Set([...src.matchAll(/callout:([A-Za-z0-9_]+)/g)].map((x) => x[1]))].sort(),
  };
}

export function parseTrigger(src) {
  const code = stripApex(src);
  const m = code.match(/\btrigger\s+(\w+)\s+on\s+(\w+)\s*\(([^)]*)\)/i);
  if (!m) return null;
  return { name: m[1], object: m[2], events: m[3].split(',').map((s) => s.trim().toLowerCase().replace(/\s+/g, ' ')) };
}

const STD_RELATIONSHIPS = { Owner: 'User', CreatedBy: 'User', LastModifiedBy: 'User', Account: 'Account', Contact: 'Contact', Parent: null, What: null, Who: null };

export function parseFlow(name, xml) {
  const start = blocks(xml, 'start')[0] || '';
  const startObject = firstTag(start, 'object');
  const fieldRefs = new Set();
  const objectRefs = new Set();
  const recordPaths = new Set();
  if (startObject) {
    objectRefs.add(startObject);
    for (const f of tagValues(start, 'field')) fieldRefs.add(`${startObject}.${f}`);
  }
  for (const tag of ['recordLookups', 'recordUpdates', 'recordCreates', 'recordDeletes']) {
    for (const b of blocks(xml, tag)) {
      let obj = firstTag(b, 'object');
      if (!obj && firstTag(b, 'inputReference') === '$Record') obj = startObject;
      if (!obj) continue;
      objectRefs.add(obj);
      for (const f of tagValues(b, 'field')) fieldRefs.add(`${obj}.${f}`);
    }
  }
  for (const m of xml.matchAll(/\$Record(?:__Prior)?\.([A-Za-z0-9_.]+)/g)) recordPaths.add(m[1]);
  for (const p of recordPaths) {
    const parts = p.split('.');
    if (!startObject) continue;
    if (parts.length === 1) fieldRefs.add(`${startObject}.${parts[0]}`);
    else if (parts.length === 2) {
      const rel = parts[0];
      const target = rel.endsWith('__r') ? null : STD_RELATIONSHIPS[rel];
      if (target) {
        objectRefs.add(target);
        fieldRefs.add(`${target}.${parts[1]}`);
      }
    }
  }
  for (const m of xml.matchAll(/\$Setup\.([A-Za-z0-9_]+__c)\.([A-Za-z0-9_]+)/g)) {
    objectRefs.add(m[1]);
    fieldRefs.add(`${m[1]}.${m[2]}`);
  }
  const apexActions = blocks(xml, 'actionCalls')
    .filter((b) => firstTag(b, 'actionType') === 'apex')
    .map((b) => firstTag(b, 'actionName'));
  const subflows = blocks(xml, 'subflows').map((b) => firstTag(b, 'flowName'));
  const ELEMENT_TAGS = ['actionCalls', 'assignments', 'decisions', 'recordCreates', 'recordUpdates', 'recordLookups', 'recordDeletes', 'screens', 'subflows', 'loops', 'formulas', 'variables', 'waits', 'collectionProcessors'];
  const elements = ELEMENT_TAGS.flatMap((t) => blocks(xml, t).map((b) => firstTag(b, 'name'))).filter(Boolean);
  const triggerOrder = firstTag(start, 'triggerOrder');
  return {
    label: firstTag(xml, 'label'),
    processType: firstTag(xml, 'processType'),
    status: firstTag(xml, 'status'),
    triggerType: firstTag(start, 'triggerType'),
    recordTriggerType: firstTag(start, 'recordTriggerType'),
    object: startObject,
    triggerOrder: triggerOrder ? Number(triggerOrder) : null,
    hasAsyncPath: /<scheduledPaths>/.test(start),
    objects: [...objectRefs].sort(),
    fields: [...fieldRefs].sort(),
    apexActions: [...new Set(apexActions)].sort(),
    subflows: [...new Set(subflows)].sort(),
    elements: [...new Set(elements)].sort(),
  };
}

export function parsePermissionSet(xml) {
  return {
    label: firstTag(xml, 'label'),
    objects: Object.fromEntries(
      blocks(xml, 'objectPermissions').map((b) => [
        firstTag(b, 'object'),
        { read: firstTag(b, 'allowRead') === 'true', create: firstTag(b, 'allowCreate') === 'true', edit: firstTag(b, 'allowEdit') === 'true', delete: firstTag(b, 'allowDelete') === 'true', viewAll: firstTag(b, 'viewAllRecords') === 'true', modifyAll: firstTag(b, 'modifyAllRecords') === 'true' },
      ]),
    ),
    fields: Object.fromEntries(
      blocks(xml, 'fieldPermissions').map((b) => [firstTag(b, 'field'), { read: firstTag(b, 'readable') === 'true', edit: firstTag(b, 'editable') === 'true' }]),
    ),
    classes: blocks(xml, 'classAccesses').filter((b) => firstTag(b, 'enabled') === 'true').map((b) => firstTag(b, 'apexClass')).sort(),
    userPermissions: blocks(xml, 'userPermissions').filter((b) => firstTag(b, 'enabled') === 'true').map((b) => firstTag(b, 'name')).sort(),
  };
}

function parseField(xml) {
  const f = { type: firstTag(xml, 'type') };
  const ref = tagValues(xml, 'referenceTo');
  if (ref.length) f.referenceTo = ref;
  const rel = firstTag(xml, 'relationshipName');
  if (rel) f.relationshipName = rel;
  const vsd = blocks(xml, 'valueSetDefinition')[0];
  if (vsd) f.values = blocks(vsd, 'value').map((v) => firstTag(v, 'fullName'));
  const formula = firstTag(xml, 'formula');
  if (formula) f.formula = formula;
  if (firstTag(xml, 'externalId') === 'true') f.externalId = true;
  return f;
}

function ensureObject(inv, name) {
  if (!inv.objects[name]) inv.objects[name] = { kind: objectKind(name), fields: {}, validationRules: {}, recordTypes: [] };
  return inv.objects[name];
}

/**
 * @param {string} rootDir folder containing SFDX source (searched recursively)
 * @param {{standardSchema?: object, label?: string}} opts
 */
export function buildInventory(rootDir, opts = {}) {
  const standardSchema = opts.standardSchema ?? loadStandardSchema();
  const inv = {
    source: opts.label ?? path.basename(path.resolve(rootDir)),
    objects: {},
    apexClasses: {},
    apexTriggers: {},
    flows: {},
    permissionSets: {},
    namedCredentials: {},
    externalCredentials: [],
    customPermissions: [],
    customMetadataRecords: [],
    customLabels: [],
    lwc: [],
  };
  const files = walk(rootDir).sort();
  for (const file of files) {
    const rel = file.split(path.sep).join('/');
    const base = path.basename(file);
    const read = () => fs.readFileSync(file, 'utf8');
    let m;
    if ((m = rel.match(/objects\/([^/]+)\/\1\.object-meta\.xml$/))) {
      const xml = read();
      const o = ensureObject(inv, m[1]);
      o.kind = objectKind(m[1], xml);
      const sm = firstTag(xml, 'sharingModel');
      if (sm) o.sharingModel = sm;
      const label = firstTag(xml.replace(/<nameField>[\s\S]*?<\/nameField>/, ''), 'label');
      if (label) o.label = label;
    } else if ((m = rel.match(/objects\/([^/]+)\/fields\/([^/]+)\.field-meta\.xml$/))) {
      ensureObject(inv, m[1]).fields[m[2]] = { origin: 'source', ...parseField(read()) };
    } else if ((m = rel.match(/objects\/([^/]+)\/validationRules\/([^/]+)\.validationRule-meta\.xml$/))) {
      const xml = read();
      ensureObject(inv, m[1]).validationRules[m[2]] = { active: firstTag(xml, 'active') === 'true', formula: firstTag(xml, 'errorConditionFormula') };
    } else if ((m = rel.match(/objects\/([^/]+)\/recordTypes\/([^/]+)\.recordType-meta\.xml$/))) {
      ensureObject(inv, m[1]).recordTypes.push(m[2]);
    } else if (base.endsWith('.cls')) {
      const name = base.slice(0, -4);
      inv.apexClasses[name] = parseApexClass(name, read());
    } else if (base.endsWith('.trigger')) {
      const t = parseTrigger(read());
      if (t) inv.apexTriggers[t.name] = { object: t.object, events: t.events };
    } else if (base.endsWith('.flow-meta.xml')) {
      const name = base.slice(0, -'.flow-meta.xml'.length);
      inv.flows[name] = parseFlow(name, read());
    } else if (base.endsWith('.permissionset-meta.xml')) {
      inv.permissionSets[base.slice(0, -'.permissionset-meta.xml'.length)] = parsePermissionSet(read());
    } else if (base.endsWith('.namedCredential-meta.xml')) {
      const xml = read();
      inv.namedCredentials[base.slice(0, -'.namedCredential-meta.xml'.length)] = {
        label: firstTag(xml, 'label'),
        type: firstTag(xml, 'namedCredentialType'),
        externalCredential: firstTag(xml, 'externalCredential'),
      };
    } else if (base.endsWith('.customPermission-meta.xml')) {
      inv.customPermissions.push(base.slice(0, -'.customPermission-meta.xml'.length));
    } else if (base.endsWith('.externalCredential-meta.xml')) {
      inv.externalCredentials.push(base.slice(0, -'.externalCredential-meta.xml'.length));
    } else if ((m = rel.match(/customMetadata\/([^/]+)\.md-meta\.xml$/))) {
      inv.customMetadataRecords.push(m[1]);
    } else if (base.endsWith('.labels-meta.xml')) {
      inv.customLabels.push(...tagValues(read(), 'fullName'));
    } else if ((m = rel.match(/lwc\/([^/]+)\/\1\.js-meta\.xml$/))) {
      inv.lwc.push(m[1]);
    }
  }
  // Standard schema: standard objects and their standard fields exist in every org snapshot.
  for (const [name, def] of Object.entries(standardSchema.objects || {})) {
    const o = ensureObject(inv, name);
    for (const [fname, fdef] of Object.entries(def.fields || {})) {
      if (!o.fields[fname]) o.fields[fname] = { origin: 'standard', ...fdef };
    }
  }
  for (const [name, o] of Object.entries(inv.objects)) {
    if (o.kind === 'standard' && !standardSchema.objects?.[name]) o.standardFieldsUnknown = true;
    for (const f of implicitFields(o.kind)) if (!o.fields[f]) o.fields[f] = { origin: 'implicit' };
  }
  // A named credential that points at an external credential proves the external credential exists.
  for (const nc of Object.values(inv.namedCredentials)) if (nc.externalCredential && !inv.externalCredentials.includes(nc.externalCredential)) inv.externalCredentials.push(nc.externalCredential);
  inv.externalCredentials.sort();
  inv.customPermissions.sort();
  inv.customMetadataRecords.sort();
  inv.customLabels.sort();
  inv.lwc.sort();
  return sortKeysDeep(inv);
}

export function sortKeysDeep(v) {
  if (Array.isArray(v)) return v.map(sortKeysDeep);
  if (v && typeof v === 'object') {
    return Object.fromEntries(Object.keys(v).sort().map((k) => [k, sortKeysDeep(v[k])]));
  }
  return v;
}

export function counts(inv) {
  const objs = Object.values(inv.objects);
  return {
    customObjects: objs.filter((o) => o.kind !== 'standard').length,
    standardObjects: objs.filter((o) => o.kind === 'standard').length,
    customFields: objs.reduce((n, o) => n + Object.keys(o.fields).filter((f) => f.endsWith('__c')).length, 0),
    apexClasses: Object.keys(inv.apexClasses).length,
    apexTriggers: Object.keys(inv.apexTriggers).length,
    flows: Object.keys(inv.flows).length,
    permissionSets: Object.keys(inv.permissionSets).length,
    namedCredentials: Object.keys(inv.namedCredentials).length,
    customMetadataRecords: inv.customMetadataRecords.length,
  };
}
