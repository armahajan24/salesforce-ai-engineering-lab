'use strict';

const fs = require('fs');
const path = require('path');

/**
 * Metadata impact analysis: "if I change/delete X, what else in this repo
 * references it?" Purely local and deterministic: it reads the SFDX source tree,
 * not the org. That makes it fast and safe, and also means it cannot see
 * references that live only in the org (reports, list views created in Setup,
 * other packages). The report says so explicitly every time.
 */

const SKIP = new Set(['node_modules', '.git', '.sfdx', '.sf', 'coverage', '.localdevserver']);
const TEXT_EXT = /\.(cls|trigger|js|html|xml|page|component|cmp|app|evt|design|json|labels-meta\.xml)$/i;

function walk(dir, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (e.isDirectory()) {
      if (!SKIP.has(e.name)) walk(path.join(dir, e.name), out);
    } else if (TEXT_EXT.test(e.name)) out.push(path.join(dir, e.name));
  }
  return out;
}

function packageDirs(projectRoot) {
  const file = path.join(projectRoot, 'sfdx-project.json');
  if (!fs.existsSync(file)) return [projectRoot];
  try {
    const proj = JSON.parse(fs.readFileSync(file, 'utf8'));
    const dirs = (proj.packageDirectories || []).map((p) => path.join(projectRoot, p.path)).filter((p) => fs.existsSync(p));
    return dirs.length ? dirs : [projectRoot];
  } catch {
    return [projectRoot];
  }
}

/** Classify a file into a metadata type from its path. */
function metadataType(file) {
  const p = file.replace(/\\/g, '/');
  if (/\.cls$/i.test(p)) return 'ApexClass';
  if (/\.trigger$/i.test(p)) return 'ApexTrigger';
  if (/\/lwc\//i.test(p)) return 'LightningComponentBundle';
  if (/\/aura\//i.test(p)) return 'AuraDefinitionBundle';
  if (/\.flow-meta\.xml$/i.test(p)) return 'Flow';
  if (/\/fields\/[^/]+\.field-meta\.xml$/i.test(p)) return 'CustomField';
  if (/\/validationRules\//i.test(p)) return 'ValidationRule';
  if (/\.object-meta\.xml$/i.test(p)) return 'CustomObject';
  if (/\.layout-meta\.xml$/i.test(p)) return 'Layout';
  if (/\.flexipage-meta\.xml$/i.test(p)) return 'FlexiPage';
  if (/\.permissionset-meta\.xml$/i.test(p)) return 'PermissionSet';
  if (/\.profile-meta\.xml$/i.test(p)) return 'Profile';
  if (/\.md-meta\.xml$/i.test(p)) return 'CustomMetadataRecord';
  if (/\.(page|component)$/i.test(p)) return 'Visualforce';
  if (/\/reports\//i.test(p)) return 'Report';
  if (/\/listViews\//i.test(p)) return 'ListView';
  if (/\/quickActions\//i.test(p)) return 'QuickAction';
  if (/\/(genAiFunctions|genAiPlugins|bots|genAiPlannerBundles)\//i.test(p)) return 'Agentforce';
  return 'Other';
}

/** How bad is it if `target` disappears, given the referencing type? */
const BREAKS_DEPLOY = new Set(['ApexClass', 'ApexTrigger', 'Flow', 'LightningComponentBundle', 'AuraDefinitionBundle', 'ValidationRule', 'Visualforce', 'Layout', 'FlexiPage', 'QuickAction', 'CustomField', 'Report', 'ListView', 'Agentforce']);

function escapeRe(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Parse the target: `Object.Field__c`, `Object__c`, an Apex class name, a Flow
 * API name or an LWC name. Returns search patterns with a confidence label.
 */
function patternsFor(target) {
  const pats = [];
  const dot = target.indexOf('.');
  if (dot > 0) {
    const obj = target.slice(0, dot);
    const field = target.slice(dot + 1);
    pats.push({ re: new RegExp(`\\b${escapeRe(obj)}\\.${escapeRe(field)}\\b`, 'i'), confidence: 'exact' });
    pats.push({ re: new RegExp(`<field>${escapeRe(obj)}\\.${escapeRe(field)}<\\/field>`, 'i'), confidence: 'exact' });
    // bare field token; the object is inferred from file context, so it is only "probable"
    pats.push({ re: new RegExp(`(^|[^\\w.])${escapeRe(field)}\\b`, 'i'), confidence: 'probable', needsObject: obj });
  } else {
    pats.push({ re: new RegExp(`\\b${escapeRe(target)}\\b`, 'i'), confidence: 'exact' });
    const kebab = target.replace(/([a-z0-9])([A-Z])/g, '$1-$2').toLowerCase();
    if (kebab !== target.toLowerCase()) pats.push({ re: new RegExp(`\\bc-${escapeRe(kebab)}\\b`), confidence: 'exact' });
  }
  return pats;
}

/** Is `file` the definition of the target itself (not a reference to it)? */
function isDefinition(file, target) {
  const p = file.replace(/\\/g, '/');
  const dot = target.indexOf('.');
  if (dot > 0) {
    const obj = target.slice(0, dot);
    const field = target.slice(dot + 1);
    return new RegExp(`/objects/${escapeRe(obj)}/fields/${escapeRe(field)}\\.field-meta\\.xml$`, 'i').test(p);
  }
  const base = path.basename(p).replace(/(\.cls|\.trigger|\.flow-meta\.xml|\.object-meta\.xml|\.cls-meta\.xml|\.trigger-meta\.xml|\.js|\.html|\.js-meta\.xml)$/i, '');
  return base.toLowerCase() === target.toLowerCase() || new RegExp(`/(lwc|aura)/${escapeRe(target)}/`, 'i').test(p) ||
    new RegExp(`/objects/${escapeRe(target)}/`, 'i').test(p);
}

function analyzeImpact(projectRoot, target) {
  const files = packageDirs(projectRoot).flatMap((d) => walk(d));
  const pats = patternsFor(target);
  const refs = [];
  for (const file of files) {
    if (isDefinition(file, target)) continue;
    const text = fs.readFileSync(file, 'utf8');
    const lines = text.split(/\r?\n/);
    const type = metadataType(file);
    const objectContext = (obj) => {
      const p = file.replace(/\\/g, '/');
      return new RegExp(`/objects/${escapeRe(obj)}/`, 'i').test(p) || new RegExp(`\\b${escapeRe(obj)}\\b`, 'i').test(text);
    };
    lines.forEach((line, i) => {
      for (const pat of pats) {
        if (!pat.re.test(line)) continue;
        if (pat.needsObject && !objectContext(pat.needsObject)) continue;
        refs.push({ file: path.relative(projectRoot, file).replace(/\\/g, '/'), line: i + 1, type, confidence: pat.confidence, text: line.trim().slice(0, 160) });
        break;
      }
    });
  }
  // keep the strongest match per (file, line)
  const byType = {};
  for (const r of refs) (byType[r.type] = byType[r.type] || []).push(r);
  const breaking = refs.filter((r) => BREAKS_DEPLOY.has(r.type));
  return {
    target,
    filesScanned: files.length,
    references: refs,
    byType,
    risk: breaking.length ? 'HIGH' : refs.length ? 'MEDIUM' : 'LOW',
    summary: breaking.length
      ? `${breaking.length} reference(s) in metadata that will fail to compile/deploy if ${target} is deleted or renamed.`
      : refs.length
        ? `${refs.length} reference(s), none in compiled metadata (permissions/config only).`
        : `No references found in local source.`,
    blindSpots: [
      'Only the local SFDX source tree is searched; references that exist only in the org (Setup-created reports, list views, other packages, managed packages) are invisible.',
      'Dynamic references (Schema.getGlobalDescribe, string-built SOQL, formula text built at runtime) cannot be resolved.',
      "Bare field-name matches are labelled 'probable' and need human confirmation."
    ]
  };
}

function formatImpact(r) {
  const out = [`Impact of changing ${r.target}: risk ${r.risk}`, r.summary, `(${r.filesScanned} files scanned)`, ''];
  for (const [type, list] of Object.entries(r.byType).sort()) {
    out.push(`${type} (${list.length})`);
    for (const x of list) out.push(`  ${x.file}:${x.line}  [${x.confidence}]  ${x.text}`);
  }
  out.push('', 'Blind spots:');
  for (const b of r.blindSpots) out.push(`  - ${b}`);
  return out.join('\n');
}

module.exports = { analyzeImpact, formatImpact, metadataType, patternsFor };
