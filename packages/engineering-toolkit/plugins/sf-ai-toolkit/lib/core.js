'use strict';

/**
 * Shared primitives for every sf-ai-toolkit analyzer: the finding shape,
 * severity ordering, inline suppressions and text/JSON formatting.
 * Zero dependencies on purpose: analyzers run inside Claude Code hooks, so
 * they must start in milliseconds and need nothing but Node >= 18.
 */

const SEVERITIES = ['CRITICAL', 'HIGH', 'MEDIUM', 'LOW', 'INFO'];
const SEVERITY_RANK = { CRITICAL: 5, HIGH: 4, MEDIUM: 3, LOW: 2, INFO: 1 };

function finding(rule, severity, message, opts = {}) {
  if (!SEVERITY_RANK[severity]) throw new Error(`Unknown severity ${severity}`);
  return {
    rule,
    severity,
    message,
    file: opts.file || null,
    line: opts.line || null,
    impact: opts.impact || '',
    recommendation: opts.recommendation || '',
    element: opts.element || null
  };
}

function atLeast(severity, threshold) {
  return SEVERITY_RANK[severity] >= SEVERITY_RANK[threshold];
}

/** Map a character offset to a 1-based line number. */
function lineIndex(source) {
  const starts = [0];
  for (let i = 0; i < source.length; i++) if (source[i] === '\n') starts.push(i + 1);
  return function lineOf(offset) {
    let lo = 0;
    let hi = starts.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (starts[mid] <= offset) lo = mid;
      else hi = mid - 1;
    }
    return lo + 1;
  };
}

/**
 * Inline suppression: `// sfai-ignore rule-a, rule-b` (or `sfai-ignore-next-line`)
 * on the finding's line or the line directly above it. `sfai-ignore all` silences
 * every rule for that line. Suppressions are intentionally line-scoped so they
 * stay visible in review.
 */
function applySuppressions(findings, source) {
  const lines = source.split(/\r?\n/);
  const re = /sfai-ignore(?:-next-line)?\s+([a-z0-9\-_, ]+|all)/i;
  function suppressed(f) {
    if (!f.line) return false;
    for (const ln of [f.line, f.line - 1]) {
      const text = lines[ln - 1];
      if (!text) continue;
      const m = text.match(re);
      if (!m) continue;
      const rules = m[1].split(/[,\s]+/).filter(Boolean).map((r) => r.toLowerCase());
      if (rules.includes('all') || rules.includes(f.rule)) return true;
    }
    return false;
  }
  return findings.filter((f) => !suppressed(f));
}

function sortFindings(findings) {
  return findings.sort(
    (a, b) =>
      SEVERITY_RANK[b.severity] - SEVERITY_RANK[a.severity] ||
      String(a.file).localeCompare(String(b.file)) ||
      (a.line || 0) - (b.line || 0)
  );
}

function formatText(results) {
  const out = [];
  let total = 0;
  for (const r of results) {
    if (r.error) {
      out.push(`${r.file}\n  ERROR ${r.error}`);
      continue;
    }
    if (!r.findings.length) continue;
    out.push(`${r.file}  (${r.analyzer})`);
    for (const f of r.findings) {
      total++;
      out.push(`  ${f.severity.padEnd(8)} ${f.line ? 'L' + f.line : '   '}  [${f.rule}] ${f.message}`);
      if (f.recommendation) out.push(`           fix: ${f.recommendation}`);
    }
  }
  const counts = {};
  for (const r of results) for (const f of r.findings || []) counts[f.severity] = (counts[f.severity] || 0) + 1;
  const summary = SEVERITIES.filter((s) => counts[s]).map((s) => `${s}=${counts[s]}`).join(' ');
  out.push(`\n${results.length} file(s) scanned, ${total} finding(s)${summary ? ': ' + summary : ''}`);
  return out.join('\n');
}

module.exports = {
  SEVERITIES,
  SEVERITY_RANK,
  finding,
  atLeast,
  lineIndex,
  applySuppressions,
  sortFindings,
  formatText
};
