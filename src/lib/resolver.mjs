// Looks up component names in an inventory. Salesforce API names are
// case-insensitive, so lookups are too; a case mismatch is reported, not failed.

export const COMPONENT_TYPES = [
  'CustomObject', 'CustomField', 'ApexClass', 'ApexMethod', 'ApexTrigger', 'Flow', 'PermissionSet',
  'NamedCredential', 'CustomMetadataType', 'CustomMetadataRecord', 'PlatformEvent', 'CustomSetting',
  'ValidationRule', 'RecordType', 'LightningComponentBundle', 'CustomPermission', 'ExternalCredential',
];

const lc = (s) => String(s).toLowerCase();

function indexBy(names) {
  const m = new Map();
  for (const n of names) m.set(lc(n), n);
  return m;
}

export function levenshtein(a, b) {
  a = lc(a);
  b = lc(b);
  const dp = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) dp[0][j] = j;
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      dp[i][j] = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
  }
  return dp[a.length][b.length];
}

/** Similarity in [0,1] after dropping suffixes, underscores and leading "is". */
export function similarity(a, b) {
  const norm = (s) => lc(s).replace(/__(c|mdt|e|r)$/, '').replace(/_/g, '').replace(/^is(?=[a-z])/, '');
  const x = norm(a);
  const y = norm(b);
  if (!x || !y) return 0;
  if (x === y) return 1;
  // One name containing the other only counts when they are close in length.
  if (x.includes(y) || y.includes(x)) return Math.min(x.length, y.length) / Math.max(x.length, y.length);
  return 1 - levenshtein(x, y) / Math.max(x.length, y.length);
}

export class Resolver {
  constructor(inv) {
    this.inv = inv;
    this.objects = indexBy(Object.keys(inv.objects));
    this.classes = indexBy(Object.keys(inv.apexClasses));
    this.triggers = indexBy(Object.keys(inv.apexTriggers));
    this.flows = indexBy(Object.keys(inv.flows));
    this.permsets = indexBy(Object.keys(inv.permissionSets));
    this.namedCreds = indexBy(Object.keys(inv.namedCredentials));
    this.cmdtRecords = indexBy(inv.customMetadataRecords);
    this.lwc = indexBy(inv.lwc || []);
    this.customPermissions = indexBy(inv.customPermissions || []);
    this.externalCredentials = indexBy(inv.externalCredentials || []);
    // Custom metadata types are often written without the __mdt suffix (e.g. in record names).
    this.cmdtTypesBare = indexBy(Object.keys(inv.objects).filter((o) => o.endsWith('__mdt')).map((o) => o.slice(0, -5)));
    this.flowElements = new Map();
    for (const [fname, f] of Object.entries(inv.flows)) for (const el of f.elements || []) this.flowElements.set(lc(el), `${fname}.${el}`);
    this.fieldsByName = new Map(); // lc field name -> [Obj.Field]
    for (const [o, def] of Object.entries(inv.objects)) {
      for (const f of Object.keys(def.fields)) {
        const k = lc(f);
        if (!this.fieldsByName.has(k)) this.fieldsByName.set(k, []);
        this.fieldsByName.get(k).push(`${o}.${f}`);
      }
    }
    this.relationships = new Map(); // lc X__r -> Obj.X__c
    for (const [o, def] of Object.entries(inv.objects)) {
      for (const [f, fd] of Object.entries(def.fields)) {
        if (fd.relationshipName) this.relationships.set(lc(fd.relationshipName + '__r'), `${o}.${f}`);
      }
    }
  }

  object(name) {
    const real = this.objects.get(lc(name));
    return real ? { found: true, name: real, def: this.inv.objects[real] } : { found: false };
  }

  /**
   * @returns {{status: 'found'|'missing'|'unverifiable', name?: string, reason?: string}}
   */
  resolve(type, rawName) {
    const name = String(rawName || '').trim();
    const named = (map, n = name) => {
      const real = map.get(lc(n));
      return real ? { status: 'found', name: real } : { status: 'missing' };
    };
    switch (type) {
      case 'CustomObject':
      case 'CustomMetadataType':
      case 'PlatformEvent':
      case 'CustomSetting': {
        const o = this.object(name);
        if (o.found) return { status: 'found', name: o.name };
        if (!/__(c|mdt|e|b|x)$/i.test(name)) return { status: 'unverifiable', reason: 'standard object not in the standard-schema snapshot' };
        return { status: 'missing' };
      }
      case 'CustomField': {
        const [objName, field] = splitPair(name);
        if (!field) return { status: 'missing', reason: 'field must be written Object.Field' };
        const o = this.object(objName);
        if (!o.found) {
          if (!/__(c|mdt|e|b|x)$/i.test(objName) && !/__c$/i.test(field)) return { status: 'unverifiable', reason: 'standard object not in snapshot' };
          return { status: 'missing', reason: `object ${objName} not found` };
        }
        const real = Object.keys(o.def.fields).find((f) => lc(f) === lc(field));
        if (real) return { status: 'found', name: `${o.name}.${real}` };
        if (o.def.standardFieldsUnknown && !/__c$/i.test(field)) return { status: 'unverifiable', reason: 'standard fields of this object not in snapshot' };
        return { status: 'missing', reason: `field not on ${o.name}` };
      }
      case 'ApexClass':
        return named(this.classes);
      case 'ApexMethod': {
        const [cls, method] = splitPair(name);
        const c = named(this.classes, cls);
        if (c.status !== 'found') return { status: 'missing', reason: `class ${cls} not found` };
        const def = this.inv.apexClasses[c.name];
        const m = def.methods.find((x) => lc(x) === lc(method));
        return m ? { status: 'found', name: `${c.name}.${m}` } : { status: 'missing', reason: `method not in ${c.name}` };
      }
      case 'ApexTrigger':
        return named(this.triggers);
      case 'Flow':
        return named(this.flows);
      case 'PermissionSet':
        return named(this.permsets);
      case 'NamedCredential':
        return named(this.namedCreds);
      case 'CustomMetadataRecord':
        return named(this.cmdtRecords, name.replace(/__mdt\./i, '.'));
      case 'LightningComponentBundle':
        return named(this.lwc);
      case 'CustomPermission':
        return named(this.customPermissions);
      case 'ExternalCredential':
        return named(this.externalCredentials);
      case 'ValidationRule':
      case 'RecordType': {
        const [objName, n] = splitPair(name);
        const o = this.object(objName);
        if (!o.found) return { status: 'missing', reason: `object ${objName} not found` };
        const list = type === 'ValidationRule' ? Object.keys(o.def.validationRules || {}) : o.def.recordTypes || [];
        const real = list.find((x) => lc(x) === lc(n));
        return real ? { status: 'found', name: `${o.name}.${real}` } : { status: 'missing' };
      }
      default:
        return { status: 'unsupported', reason: `type ${type} is not checked` };
    }
  }

  /** Closest existing names of the same type, for "did you mean" hints and duplicate detection. */
  nearest(type, name, limit = 3, threshold = 0.75) {
    let pool = [];
    let target = name;
    let prefix = '';
    if (type === 'CustomField') {
      const [objName, field] = splitPair(name);
      const o = this.object(objName);
      if (!o.found) return [];
      pool = Object.entries(o.def.fields).filter(([, f]) => f.origin === 'source').map(([f]) => f);
      target = field;
      prefix = o.name + '.';
    } else if (['CustomObject', 'CustomMetadataType', 'PlatformEvent', 'CustomSetting'].includes(type)) pool = [...this.objects.values()];
    else if (type === 'ApexClass') pool = [...this.classes.values()];
    else if (type === 'Flow') pool = [...this.flows.values()];
    else if (type === 'PermissionSet') pool = [...this.permsets.values()];
    else if (type === 'NamedCredential') pool = [...this.namedCreds.values()];
    else if (type === 'ApexTrigger') pool = [...this.triggers.values()];
    return pool
      .map((p) => ({ name: prefix + p, score: similarity(target, p) }))
      .filter((x) => x.score >= threshold && lc(x.name) !== lc(prefix + target))
      // A test class for an existing class (FooTest vs Foo) is the convention, not a duplicate.
      .filter((x) => !(type === 'ApexClass' && (lc(target) === lc(x.name) + 'test' || lc(x.name) === lc(target) + 'test')))
      .sort((a, b) => b.score - a.score || a.name.localeCompare(b.name))
      .slice(0, limit);
  }

  /** Any component of any type with this bare name (used for backticked identifiers). */
  anyByName(name) {
    const hits = [];
    const tries = [
      ['CustomObject', this.objects], ['ApexClass', this.classes], ['ApexTrigger', this.triggers], ['Flow', this.flows],
      ['PermissionSet', this.permsets], ['NamedCredential', this.namedCreds], ['CustomMetadataRecord', this.cmdtRecords], ['LightningComponentBundle', this.lwc],
      ['CustomPermission', this.customPermissions], ['ExternalCredential', this.externalCredentials], ['CustomMetadataType', this.cmdtTypesBare], ['FlowElement', this.flowElements],
    ];
    for (const [t, map] of tries) if (map.has(lc(name))) hits.push({ type: t, name: map.get(lc(name)) });
    const fields = this.fieldsByName.get(lc(name));
    if (fields && /__c$/i.test(name)) hits.push({ type: 'CustomField', name: fields[0] });
    for (const [o, def] of Object.entries(this.inv.objects)) {
      for (const vr of Object.keys(def.validationRules || {})) if (lc(vr) === lc(name)) hits.push({ type: 'ValidationRule', name: `${o}.${vr}` });
    }
    return hits;
  }
}

export function splitPair(name) {
  const i = String(name).indexOf('.');
  return i < 0 ? [name, null] : [name.slice(0, i), name.slice(i + 1)];
}
