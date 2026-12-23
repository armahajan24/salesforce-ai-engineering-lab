// Deterministic mutant generator for the FIXED app (the correct implementation).
// Mutation score = mutants killed by a suite / mutants generated. Equivalent mutants are not
// removed automatically; the ones identified by manual review are listed in EQUIVALENT below.
//
//   node framework/mutation/generate-mutants.mjs [--apex-limit 16]
//
// Writes experiments/results/js-mutants.json and experiments/results/apex-mutants.json
import path from 'node:path';
import crypto from 'node:crypto';
import { ROOT, writeJson } from '../lib/util.mjs';
import { materialize } from '../lib/variants.mjs';

const args = process.argv.slice(2);
const APEX_LIMIT = Number(args.includes('--apex-limit') ? args[args.indexOf('--apex-limit') + 1] : 16);

// [operator, from, to]. Applied at every occurrence outside comments.
const JS_OPS = [
  ['ROR', ' > 0', ' >= 0'],
  ['LCR', ' && ', ' || '],
  ['LCR', ' || ', ' && '],
  ['AOR', 'a + b', 'a - b'],
  ['LIT', ', 0)', ', 1)'],
  ['LIT', "value: ''", "value: 'All'"],
  ['LIT', "'Unknown error'", "''"],
  ['NEG', 'if (!this.error)', 'if (this.error)'],
  ['RET', 'return Array.isArray(this.orders);', 'return true;'],
  ['STM', 'this.error = undefined;', ''],
  ['STM', 'this.orders = undefined;', ''],
  ['VAL', 'event.detail.value', 'event.detail'],
  ['VAL', "{ label: 'Gold', value: 'Gold' }", "{ label: 'Gold', value: 'gold' }"],
  ['LIT', 'o.Amount__c || 0', 'o.Amount__c'],
  ['RET', '.reduce((a, b) => a + b, 0)', '.length']
];

const APEX_OPS = [
  ['ROR', ' >= ', ' > '],
  ['ROR', ' < ', ' <= '],
  ['ROR', ' <= ', ' < '],
  ['ROR', ' == ', ' != '],
  ['LCR', ' || ', ' && '],
  ['LCR', ' && ', ' || '],
  ['AOR', ' += ', ' -= '],
  ['MTH', 'Math.min(', 'Math.max('],
  ['RND', 'RoundingMode.HALF_UP', 'RoundingMode.DOWN'],
  ['BOL', 'result.success = true;', 'result.success = false;'],
  ['STR', "ord.Status__c = 'Approved';", "ord.Status__c = 'New';"],
  ['STR', "ord.Status__c = 'Rejected';", "ord.Status__c = 'New';"],
  ['LIT', "'SILVER' => 5", "'SILVER' => 0"],
  ['LIT', "'US' => 0.0725", "'US' => 0.07"],
  ['STM', "            binds.put('tier', tier);\n", ''],
  ['NEG', 'if (!TIER_PCT.containsKey(normalizedTier))', 'if (TIER_PCT.containsKey(normalizedTier))'],
  ['ACC', 'AccessType.READABLE', 'AccessType.UPDATABLE']
];

// Mutants judged equivalent (no observable behaviour change) after manual review.
const EQUIVALENT = new Set([]);

function commentRanges(text) {
  const ranges = [];
  const re = /\/\*[\s\S]*?\*\/|\/\/[^\n]*/g;
  let m;
  while ((m = re.exec(text))) ranges.push([m.index, m.index + m[0].length]);
  return ranges;
}

function generate(files, filter, ops, prefix) {
  const out = [];
  for (const [rel, text] of files) {
    if (!filter(rel)) continue;
    const comments = commentRanges(text);
    for (const [op, from, to] of ops) {
      let idx = -1;
      let n = 0;
      while ((idx = text.indexOf(from, idx + 1)) >= 0) {
        const index = n++;
        if (comments.some(([a, b]) => idx >= a && idx < b)) continue;
        const line = text.slice(0, idx).split('\n').length;
        const id = `${prefix}${String(out.length + 1).padStart(2, '0')}`;
        out.push({ id, op, file: rel, from, to, index, line, equivalent: EQUIVALENT.has(id) });
      }
    }
  }
  return out;
}

const files = materialize('fixed');
const js = generate(files, (f) => f.endsWith('lwc/tfOrderTable/tfOrderTable.js'), JS_OPS, 'JS');
let apex = generate(files, (f) => f.endsWith('.cls'), APEX_OPS, 'AX');

// Apex mutants cost a deploy plus a full org test run each, so cap them with a stable,
// seed-free selection: sort by sha1(id + file + line) and keep the first N, then renumber.
if (apex.length > APEX_LIMIT) {
  const key = (m) => crypto.createHash('sha1').update(`${m.file}:${m.line}:${m.op}:${m.from}`).digest('hex');
  apex = apex
    .map((m) => ({ ...m, k: key(m) }))
    .sort((a, b) => (a.k < b.k ? -1 : 1))
    .slice(0, APEX_LIMIT)
    .sort((a, b) => (a.file + a.line < b.file + b.line ? -1 : 1))
    .map(({ k, ...m }, i) => ({ ...m, id: `AX${String(i + 1).padStart(2, '0')}` }));
}

// Sanity: every mutant must change the file.
for (const m of [...js, ...apex]) materialize('fixed', m);

writeJson(path.join(ROOT, 'experiments', 'results', 'js-mutants.json'), js);
writeJson(path.join(ROOT, 'experiments', 'results', 'apex-mutants.json'), apex);
console.log(`JS mutants: ${js.length}; Apex mutants: ${apex.length} (cap ${APEX_LIMIT})`);
for (const m of [...js, ...apex]) console.log(`${m.id} ${m.op} ${path.basename(m.file)}:${m.line} ${JSON.stringify(m.from)} -> ${JSON.stringify(m.to)}`);
