#!/usr/bin/env node
'use strict';

/**
 * Compare sf-ai-toolkit analyzers with Salesforce Code Analyzer on the SAME fixtures.
 * Ground truth = the `expect:` markers seeded in tests/fixtures (Apex, LWC, permission sets)
 * plus the Flow fixtures' known defect (file name = defect).
 *
 *   sf code-analyzer run --workspace tests/fixtures --rule-selector Recommended \
 *     --output-file validation/evidence/code-analyzer-fixtures.json
 *   node validation/compare-code-analyzer.js > validation/evidence/code-analyzer-comparison.md
 *
 * A Code Analyzer violation "matches" a seeded defect when it is on the same file and line
 * (for Flow: same file). The matching rule names are listed so a reader can judge whether
 * the match is the same defect or a coincidence on that line.
 */

const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..');
const { expectedFrom } = require(path.join(ROOT, 'tests', 'helpers'));
const { scanPaths } = require(path.join(ROOT, 'plugins', 'sf-ai-toolkit', 'lib', 'scan'));

const caFile = process.argv[2] || path.join(__dirname, 'evidence', 'code-analyzer-fixtures.json');
const ca = JSON.parse(fs.readFileSync(caFile, 'utf8'));
const FIX = path.join(ROOT, 'tests', 'fixtures');
const norm = (p) => path.relative(ROOT, path.resolve(ROOT, p)).replace(/\\/g, '/');

const caByFileLine = new Map();
const caByFile = new Map();
for (const v of ca.violations) {
  const loc = v.locations[v.primaryLocationIndex || 0];
  if (!loc || !loc.file) continue;
  const f = norm(loc.file);
  const key = `${f}:${loc.startLine}`;
  (caByFileLine.get(key) || caByFileLine.set(key, []).get(key)).push(`${v.engine}:${v.rule}`);
  (caByFile.get(f) || caByFile.set(f, []).get(f)).push(`${v.engine}:${v.rule}`);
}

const ours = new Map();
for (const r of scanPaths([FIX])) for (const f of r.findings) ours.set(`${norm(r.file)}:${f.line}:${f.rule}`, f);

// Which Code Analyzer rules detect the SAME defect class as each toolkit rule.
const EQUIV = {
  'soql-in-loop': ['OperationWithLimitsInLoop'], 'dml-in-loop': ['OperationWithLimitsInLoop'], 'callout-in-loop': ['OperationWithLimitsInLoop'],
  'soql-missing-user-mode': ['ApexCRUDViolation'], 'dml-missing-user-mode': ['ApexCRUDViolation'],
  'missing-sharing-declaration': ['ApexSharingViolations'], 'without-sharing-unjustified': ['ApexSharingViolations'],
  'hardcoded-id': ['AvoidHardcodingId'], 'trigger-contains-logic': ['AvoidLogicInTrigger'], 'soql-injection': ['ApexSOQLInjection'],
  'hardcoded-credential': ['ApexSuggestUsingNamedCred'], 'hardcoded-endpoint': ['ApexSuggestUsingNamedCred'],
  'test-see-all-data': ['ApexUnitTestShouldNotUseSeeAllDataTrue'], 'test-without-assertions': ['ApexUnitTestClassShouldHaveAsserts'],
  'lwc-api-mutation': ['@lwc/lwc/no-api-reassignments'], 'lwc-unsafe-html': ['@lwc/lwc/no-inner-html'], 'lwc-eval': ['no-eval', 'no-new-func', '@lwc/lwc/no-eval'], 'lwc-console': ['no-console'],
  '(flow) dml-inside-loop': ['DbInLoop'], '(flow) get-inside-loop': ['DbInLoop'], '(flow) recursion-risk': ['SameRecordUpdate', 'RecursiveAfterUpdate'],
  '(flow) missing-fault': ['MissingFaultPath'], '(flow) unused-variable': ['UnusedVariable']
};
const equivalent = (rule, hits) => (EQUIV[rule] || []).some((e) => hits.some((h) => h.split(':').slice(1).join(':') === e));
const rows = [];
function walk(dir) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p);
    else if (/\.(cls|trigger|js|permissionset-meta\.xml)$/.test(e.name) && !/[\\/]project[\\/]/.test(p)) {
      const rel = norm(p);
      for (const exp of expectedFrom(fs.readFileSync(p, 'utf8'))) {
        const [rule, line] = exp.split('@');
        const caHits = caByFileLine.get(`${rel}:${line}`) || [];
        rows.push({ file: rel, line: Number(line), rule, ours: ours.has(`${rel}:${line}:${rule}`), ca: caHits });
      }
    }
  }
}
walk(FIX);
for (const flow of fs.readdirSync(path.join(FIX, 'flow')).filter((f) => f !== 'good-flow.flow-meta.xml')) {
  const rel = norm(path.join(FIX, 'flow', flow));
  const rule = flow.replace('.flow-meta.xml', '');
  const oursHit = [...ours.keys()].some((k) => k.startsWith(rel + ':') && k.endsWith(':' + rule.replace('missing-fault', 'missing-fault-connector').replace('unused-variable', 'unused-resource')));
  rows.push({ file: rel, line: null, rule: `(flow) ${rule}`, ours: oursHit || [...ours.keys()].some((k) => k.startsWith(rel + ':')), ca: caByFile.get(rel) || [] });
}

rows.sort((a, b) => a.file.localeCompare(b.file) || (a.line || 0) - (b.line || 0));
for (const r of rows) r.equiv = equivalent(r.rule, r.ca);
const caEquiv = rows.filter((r) => r.equiv).length;
const oursCount = rows.filter((r) => r.ours).length;
const caMissed = rows.filter((r) => !r.equiv).map((r) => r.rule);

const cleanFiles = ['apex/GoodAccountService.cls', 'apex/GoodServiceTest.cls', 'apex/SafeDynamicQuery.cls', 'apex/GoodOpportunityTrigger.trigger', 'lwc/lwc/goodPanel/goodPanel.js', 'flow/good-flow.flow-meta.xml', 'metadata/TK_Reader.permissionset-meta.xml'].map((f) => norm(path.join(FIX, f)));
const out = [];
out.push('# sf-ai-toolkit vs Salesforce Code Analyzer on the seeded fixtures', '');
out.push(`Code Analyzer versions: \`${JSON.stringify(ca.versions)}\`, rule selector: Recommended.`, '');
out.push(`Seeded defects: **${rows.length}**.`, '');
out.push('**Selection bias, read first:** these fixtures were written while building the toolkit analyzers, so the toolkit detecting all of them is expected by construction and is NOT evidence of better recall on real code. The useful signal is which defect classes Code Analyzer\'s Recommended rules do not cover, and how noisy each tool is on clean code.', '');
out.push('| | count |', '|---|---|');
out.push(`| detected by sf-ai-toolkit (by construction) | ${oursCount} / ${rows.length} |`);
out.push(`| detected by Code Analyzer with an equivalent rule on the same line/file | ${caEquiv} / ${rows.length} |`, '');
out.push('Defect classes with at least one seeded instance that Code Analyzer (Recommended selector only; \`--rule-selector all\` enables more PMD rules and was not measured) did not flag with an equivalent rule: ' + [...new Set(caMissed)].map((r) => '`' + r + '`').join(', '), '');
out.push('Code Analyzer findings on the *clean* fixtures (files with zero seeded defects):', '');
out.push('| clean fixture | Code Analyzer violations | sf-ai-toolkit findings |', '|---|---|---|');
for (const f of cleanFiles) {
  const oursCount = [...ours.keys()].filter((k) => k.startsWith(f + ':')).length;
  const caList = caByFile.get(f) || [];
  out.push(`| ${f.replace('tests/fixtures/', '')} | ${caList.length}${caList.length ? ' (' + [...new Set(caList)].join(', ') + ')' : ''} | ${oursCount} |`);
}
out.push('', '## Per defect', '', '| fixture | line | seeded defect | sf-ai-toolkit | CA equivalent? | Code Analyzer rule(s) on that line |', '|---|---|---|---|---|---|');
for (const r of rows) {
  out.push(`| ${r.file.replace('tests/fixtures/', '')} | ${r.line ?? '-'} | ${r.rule} | ${r.ours ? 'yes' : 'no'} | ${r.equiv ? 'yes' : 'no'} | ${r.ca.length ? [...new Set(r.ca)].join(', ') : '-'} |`);
}
out.push('', 'Notes: a same-line Code Analyzer hit may be a different rule than the seeded defect (e.g. ApexDoc on a declaration line). Read the rule names before concluding. Flow rows compare at file level because Code Analyzer Flow Scanner and this toolkit report elements differently.');
console.log(out.join('\n'));
