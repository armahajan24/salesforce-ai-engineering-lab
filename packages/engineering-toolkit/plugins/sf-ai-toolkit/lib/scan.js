'use strict';

const fs = require('fs');
const path = require('path');
const { analyzeApex } = require('./apex-rules');
const { analyzeLwcJs } = require('./lwc-rules');
const { analyzePermissions } = require('./metadata-rules');
const { buildFlowModel } = require('./flow/flow-model');
const { analyze: analyzeFlowModel } = require('./flow/rules');
const { loadConfig: loadFlowConfig } = require('./flow/config');
const { sortFindings } = require('./core');

const SKIP_DIRS = new Set(['node_modules', '.git', '.sfdx', '.sf', '.localdevserver', 'coverage', '__tests__', '.claude']);

/** Which analyzer (if any) owns a file. Paths may use either separator. */
function analyzerFor(filePath) {
  const p = filePath.replace(/\\/g, '/');
  if (/\.(cls|trigger)$/i.test(p)) return 'apex';
  if (/\.flow-meta\.xml$/i.test(p)) return 'flow';
  if (/\.(permissionset|profile)-meta\.xml$/i.test(p)) return 'permissions';
  if (/\/lwc\/[^/]+\/[^/]+\.js$/i.test(p) && !/\.(test|spec)\.js$/i.test(p) && !/__tests__/.test(p)) return 'lwc';
  return null;
}

function analyzeFlowSource(source, file) {
  const { config } = loadFlowConfig(path.dirname(path.resolve(file)));
  const model = buildFlowModel(source);
  const lines = source.split(/\r?\n/);
  return sortFindings(
    analyzeFlowModel(model, config).map((f) => {
      // Flow rules report elements, not lines: resolve the element's <name> line for editors.
      let line = null;
      if (f.element) {
        const idx = lines.findIndex((l) => l.includes(`<name>${f.element}</name>`));
        if (idx !== -1) line = idx + 1;
      }
      return { ...f, file, line };
    })
  );
}

function analyzeFile(filePath, source) {
  const kind = analyzerFor(filePath);
  if (!kind) return null;
  const text = source == null ? fs.readFileSync(filePath, 'utf8') : source;
  switch (kind) {
    case 'apex': return { file: filePath, analyzer: kind, findings: analyzeApex(text, filePath) };
    case 'lwc': return { file: filePath, analyzer: kind, findings: analyzeLwcJs(text, filePath) };
    case 'permissions': return { file: filePath, analyzer: kind, findings: analyzePermissions(text, filePath) };
    case 'flow': return { file: filePath, analyzer: kind, findings: analyzeFlowSource(text, filePath) };
    default: return null;
  }
}

function collectFiles(target, out = []) {
  const st = fs.statSync(target);
  if (st.isFile()) {
    if (analyzerFor(target)) out.push(target);
    return out;
  }
  for (const entry of fs.readdirSync(target, { withFileTypes: true })) {
    if (entry.isDirectory()) {
      if (!SKIP_DIRS.has(entry.name)) collectFiles(path.join(target, entry.name), out);
    } else if (analyzerFor(path.join(target, entry.name))) out.push(path.join(target, entry.name));
  }
  return out;
}

function scanPaths(targets, { disabledRules = [] } = {}) {
  const results = [];
  for (const t of targets) {
    for (const f of collectFiles(t)) {
      try {
        const r = analyzeFile(f);
        if (r) {
          r.findings = r.findings.filter((x) => !disabledRules.includes(x.rule));
          results.push(r);
        }
      } catch (err) {
        results.push({ file: f, analyzer: analyzerFor(f), findings: [], error: err.message });
      }
    }
  }
  return results;
}

module.exports = { analyzerFor, analyzeFile, collectFiles, scanPaths };
