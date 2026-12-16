// Evaluates the golden datasets against whatever version of the app is deployed in the org,
// using anonymous Apex (no DML, nothing persisted). One `sf apex run` call per dataset.
//   node evals/golden/run-golden.mjs --label shipped
import fs from 'node:fs';
import path from 'node:path';
import { ROOT, WORK, readJson, writeJson, run, TARGET_ORG } from '../../framework/lib/util.mjs';
import '../../framework/lib/org.mjs'; // enforces the org guard

const label = process.argv.includes('--label') ? process.argv[process.argv.indexOf('--label') + 1] : 'current';
const lit = (v) => (v === null ? 'null' : typeof v === 'number' ? String(v) : `'${String(v).replace(/'/g, "\\'")}'`);

function apexFor(ds, call) {
  const lines = ['Map<String, String> out = new Map<String, String>();'];
  for (const c of ds.cases) {
    lines.push(`try { out.put('${c.id}', String.valueOf(${call(c)})); } catch (Exception e) { out.put('${c.id}', e.getTypeName()); }`);
  }
  lines.push("System.debug(LoggingLevel.ERROR, 'GOLDEN_JSON=' + JSON.serialize(out));");
  return lines.join('\n');
}

const datasets = [
  { name: 'discount', file: 'discount-cases.json', call: (c) => `TfDiscountService.calculateDiscountPct(${lit(c.amount)}, ${lit(c.tier)})` },
  { name: 'tax', file: 'tax-cases.json', call: (c) => `TfTaxCalculator.calculateTax(${lit(c.amount)}, ${lit(c.region)})` }
];

const report = { label, org: TARGET_ORG, ranAt: new Date().toISOString(), datasets: {} };
for (const d of datasets) {
  const ds = readJson(path.join(ROOT, 'datasets', 'golden', d.file));
  const file = path.join(WORK, `golden-${d.name}.apex`);
  fs.mkdirSync(WORK, { recursive: true });
  fs.writeFileSync(file, apexFor(ds, d.call));
  const r = run('sf', ['apex', 'run', '--file', file, '--target-org', TARGET_ORG, '--json']);
  const j = JSON.parse(r.stdout.slice(r.stdout.indexOf('{')));
  const m = (j.result && j.result.logs ? j.result.logs : '').match(/GOLDEN_JSON=(\{.*\})/);
  if (!m) {
    report.datasets[d.name] = { error: (j.result && (j.result.compileProblem || j.result.exceptionMessage)) || j.message };
    continue;
  }
  const actual = JSON.parse(m[1]);
  const cases = ds.cases.map((c) => {
    const got = actual[c.id];
    const exp = typeof c.expected === 'number' ? Number(got) === c.expected : String(got).endsWith(c.expected);
    return { id: c.id, rule: c.rule, expected: c.expected, actual: got, pass: exp };
  });
  report.datasets[d.name] = { passed: cases.filter((c) => c.pass).length, total: cases.length, failures: cases.filter((c) => !c.pass), cases };
  console.log(`${label} ${d.name}: ${cases.filter((c) => c.pass).length}/${cases.length}${cases.some((c) => !c.pass) ? ' failing: ' + cases.filter((c) => !c.pass).map((c) => `${c.id}(${c.rule}) got ${c.actual}`).join(', ') : ''}`);
}
writeJson(path.join(ROOT, 'experiments', 'results', 'golden', `${label}.json`), report);
