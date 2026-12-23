// Prints a compact, honest summary of an `sf project deploy start --json` result.
import { readFileSync } from 'node:fs';
const d = JSON.parse(readFileSync(process.argv[2], 'utf8'));
const r = d.result ?? {};
const arr = (x) => (Array.isArray(x) ? x : x ? [x] : []);
console.log(`deploy status: ${r.status ?? d.name ?? 'unknown'} ${d.message ? '- ' + d.message.slice(0, 300) : ''}`);
for (const f of arr(r.details?.componentFailures)) console.log(`  FAIL ${f.componentType} ${f.fullName}: ${f.problem}`);
const t = r.details?.runTestResult ?? {};
console.log(`apex tests run: ${t.numTestsRun ?? 0}, failures: ${t.numFailures ?? 0}`);
for (const f of arr(t.failures)) console.log(`  TEST FAIL ${f.name}.${f.methodName}: ${f.message}\n    ${String(f.stackTrace ?? '').slice(0, 300)}`);
for (const c of arr(t.codeCoverage)) {
  const total = Number(c.numLocations ?? 0), notCovered = Number(c.numLocationsNotCovered ?? 0);
  if (total) console.log(`  coverage ${c.name}: ${(((total - notCovered) / total) * 100).toFixed(1)}% (${total - notCovered}/${total})`);
}
process.exit(r.status === 'Succeeded' ? 0 : 1);
