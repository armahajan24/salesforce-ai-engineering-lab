'use strict';

const fs = require('fs');
const path = require('path');
const { finding } = require('./core');
const { mask } = require('./apex-lexer');

/**
 * Deployment preflight: local, deterministic checks that catch the cheap
 * failures before a (slow) org round-trip, and compute the exact
 * RunSpecifiedTests list for the Apex being deployed.
 */

function walk(dir, out = []) {
  if (!fs.existsSync(dir)) return out;
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (e.isDirectory()) {
      if (!['node_modules', '.git', '.sf', '.sfdx'].includes(e.name)) walk(path.join(dir, e.name), out);
    } else out.push(path.join(dir, e.name));
  }
  return out;
}

function apiVersionOf(metaXml) {
  const m = metaXml.match(/<apiVersion>([\d.]+)<\/apiVersion>/);
  return m ? parseFloat(m[1]) : null;
}

function preflight(projectRoot, { sourceDirs } = {}) {
  const findings = [];
  const projFile = path.join(projectRoot, 'sfdx-project.json');
  let project = null;
  if (!fs.existsSync(projFile)) {
    findings.push(finding('no-sfdx-project', 'CRITICAL', 'sfdx-project.json not found; this is not a Salesforce DX project root.', { file: projFile }));
    return { findings, apexClasses: [], testClasses: [], specifiedTests: [], command: null };
  }
  try {
    project = JSON.parse(fs.readFileSync(projFile, 'utf8'));
  } catch (err) {
    findings.push(finding('invalid-sfdx-project', 'CRITICAL', `sfdx-project.json is not valid JSON: ${err.message}`, { file: projFile }));
    return { findings, apexClasses: [], testClasses: [], specifiedTests: [], command: null };
  }
  const sourceApi = project.sourceApiVersion ? parseFloat(project.sourceApiVersion) : null;
  if (!sourceApi) findings.push(finding('no-source-api-version', 'LOW', 'sfdx-project.json has no sourceApiVersion; the CLI will use the org version.', { file: projFile }));

  const dirs = (sourceDirs && sourceDirs.length ? sourceDirs : (project.packageDirectories || []).map((p) => p.path)).map((d) => path.resolve(projectRoot, d));
  const files = dirs.flatMap((d) => walk(d));
  const apexClasses = [];
  const testClasses = [];
  const sources = {};

  for (const f of files) {
    const rel = path.relative(projectRoot, f).replace(/\\/g, '/');
    if (/\.(cls|trigger)$/i.test(f)) {
      if (!fs.existsSync(f + '-meta.xml')) {
        findings.push(finding('missing-meta-xml', 'HIGH', `${rel} has no companion -meta.xml; the deploy will reject it.`, { file: rel }));
      }
      const src = fs.readFileSync(f, 'utf8');
      const name = path.basename(f).replace(/\.(cls|trigger)$/i, '');
      sources[name] = mask(src).masked;
      if (/\.cls$/i.test(f)) {
        const isTest = /@isTest\b/i.test(sources[name]);
        (isTest ? testClasses : apexClasses).push(name);
      } else apexClasses.push(name);
    }
    if (/-meta\.xml$/i.test(f) && /\.(cls|trigger|page|component)-meta\.xml$|\.js-meta\.xml$/i.test(f)) {
      const v = apiVersionOf(fs.readFileSync(f, 'utf8'));
      if (v && v < 50) findings.push(finding('old-api-version', 'MEDIUM', `${rel} uses API ${v}; behaviour (e.g. security enforcement, LWC features) differs from current versions.`, { file: rel }));
      if (v && sourceApi && v > sourceApi) findings.push(finding('api-version-ahead', 'HIGH', `${rel} uses API ${v} but sourceApiVersion is ${sourceApi}; the target org may reject it.`, { file: rel }));
    }
  }

  // Which tests can cover which classes? Heuristic: the test names the class, or names a class that leads to it.
  const mentions = (from, cls) => new RegExp(`\\b${cls}\\b`).test(sources[from]);
  const covered = new Map(apexClasses.map((cls) => [cls, testClasses.filter((t) => mentions(t, cls))]));
  const direct = new Set(apexClasses.filter((cls) => covered.get(cls).length));
  for (let changed = true; changed; ) {
    changed = false;
    for (const cls of apexClasses.filter((c) => !covered.get(c).length)) {
      const via = apexClasses.filter((c) => c !== cls && covered.get(c).length && mentions(c, cls));
      if (!via.length) continue;
      covered.set(cls, [...new Set(via.flatMap((c) => covered.get(c)))]);
      changed = true;
    }
  }
  for (const [cls, tests] of covered) {
    if (!tests.length) {
      findings.push(finding('no-test-class', 'HIGH', `No test class in the deployment reaches ${cls}; RunSpecifiedTests needs >= 75% coverage per class.`, { element: cls }));
    } else if (!direct.has(cls)) {
      findings.push(finding('indirect-test-only', 'LOW', `${cls} is only tested through other classes (${tests.join(', ')}). Check its coverage in the validation result.`, { element: cls }));
    }
  }
  const specifiedTests = [...new Set([...covered.values()].flat())].sort();
  const dirArgs = dirs.map((d) => `--source-dir "${path.relative(projectRoot, d).replace(/\\/g, '/') || '.'}"`).join(' ');
  const command = apexClasses.length || testClasses.length
    ? `sf project deploy validate ${dirArgs} --test-level RunSpecifiedTests ${specifiedTests.map((t) => `--tests ${t}`).join(' ')} --target-org <alias>`
    : `sf project deploy validate ${dirArgs} --test-level NoTestRun --target-org <alias>`;
  return { findings, apexClasses, testClasses, specifiedTests, command };
}

module.exports = { preflight };
