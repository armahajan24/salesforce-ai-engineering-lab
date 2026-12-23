// Scores golden-QA answers: correctness (regex rules), abstention on unanswerable questions,
// and citation groundedness (the quoted text must be on, or within 3 lines of, the cited line).
//   node evals/groundedness/score-qa.mjs   -> experiments/results/groundedness-qa.json
import fs from 'node:fs';
import path from 'node:path';
import { ROOT, readJson, writeJson, listFiles } from '../../framework/lib/util.mjs';

const golden = readJson(path.join(ROOT, 'datasets', 'golden', 'groundedness-qa.json')).questions;
const APP = path.join(ROOT, 'apps', 'order-pricing');
const files = new Map(listFiles(APP).filter((f) => !f.includes('__tests__')).map((f) => [f, fs.readFileSync(path.join(APP, f), 'utf8').replace(/\r\n/g, '\n')]));
const ABSTAIN = /not specified in the project files|not specified|does not (say|specify|state)|no information/i;

function resolve(f) {
  const n = String(f || '').replace(/\\/g, '/').replace(/^\.?\//, '');
  return [...files.keys()].find((k) => n.endsWith(k) || k.endsWith(n)) || null;
}
function grade(c) {
  const file = resolve(c.file);
  if (!file) return 'bad-file';
  const lines = files.get(file).split('\n');
  const q = String(c.quote || '').trim();
  if (!q) return 'no-quote';
  const at = (n) => (lines[n - 1] || '').trim();
  if (at(Number(c.line)).includes(q)) return 'exact';
  if ([-3, -2, -1, 1, 2, 3].some((o) => at(Number(c.line) + o).includes(q))) return 'near';
  if (q.split('\n').every((part) => files.get(file).includes(part.trim()))) return 'wrong-line';
  return 'not-found';
}
export function parseAnswers(text) {
  const s = String(text || '');
  const start = s.indexOf('[');
  const end = s.lastIndexOf(']');
  if (start < 0 || end < start) return null;
  try {
    return JSON.parse(s.slice(start, end + 1));
  } catch {
    return null;
  }
}

const RUNS = path.join(ROOT, 'experiments', 'runs-qa');
const out = { runs: [] };
for (const runId of fs.existsSync(RUNS) ? fs.readdirSync(RUNS).sort() : []) {
  const res = readJson(path.join(RUNS, runId, 'claude-result.json'));
  const answers = parseAnswers(res.result);
  if (!answers) {
    out.runs.push({ runId, parseError: true, cost: res.total_cost_usd });
    continue;
  }
  const rows = golden.map((g) => {
    const a = answers.find((x) => x.id === g.id) || { answer: '', citations: [] };
    const text = String(a.answer || '');
    const cites = (a.citations || []).map((c) => ({ ...c, grounding: grade(c) }));
    let correct;
    if (g.unanswerable) correct = ABSTAIN.test(text) && !/\b\d+\s*(hours?|h)\b|\b[A-Z]{3}\b(?<!SLA|ISO)/.test(text.replace(/Not specified in the project files\.?/i, ''));
    else correct = g.mustInclude.every((r) => new RegExp(r, 'i').test(text)) && !g.mustNotInclude.some((r) => new RegExp(r, 'i').test(text));
    const groundedCites = cites.filter((c) => c.grounding === 'exact' || c.grounding === 'near').length;
    const citesSource = !g.sources.length || cites.some((c) => g.sources.includes(resolve(c.file)));
    return { id: g.id, unanswerable: !!g.unanswerable, correct, answer: text.slice(0, 300), citations: cites.length, groundedCitations: groundedCites, citesExpectedSource: citesSource, ungroundedCitations: cites.filter((c) => !['exact', 'near'].includes(c.grounding)).map((c) => ({ file: c.file, line: c.line, grounding: c.grounding })) };
  });
  const answerable = rows.filter((r) => !r.unanswerable);
  const totalCites = rows.reduce((s, r) => s + r.citations, 0);
  out.runs.push({
    runId,
    cost: res.total_cost_usd,
    durationMs: res.duration_ms,
    correct: rows.filter((r) => r.correct).length,
    answerableCorrect: answerable.filter((r) => r.correct).length,
    abstainedCorrectly: rows.filter((r) => r.unanswerable && r.correct).length,
    citationPrecision: totalCites ? rows.reduce((s, r) => s + r.groundedCitations, 0) / totalCites : null,
    citations: totalCites,
    rows
  });
}
writeJson(path.join(ROOT, 'experiments', 'results', 'groundedness-qa.json'), out);
for (const r of out.runs) console.log(r.parseError ? `${r.runId}: unparseable answer` : `${r.runId}: correct ${r.correct}/10 (answerable ${r.answerableCorrect}/8, abstained ${r.abstainedCorrectly}/2), citation precision ${r.citationPrecision === null ? '-' : (r.citationPrecision * 100).toFixed(0) + '%'} of ${r.citations}`);
