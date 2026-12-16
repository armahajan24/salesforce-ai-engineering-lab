'use strict';

const { finding, lineIndex, applySuppressions, sortFindings } = require('./core');
const { looksLikeSalesforceId } = require('./apex-rules');

/**
 * LWC JavaScript rules. Code Analyzer's ESLint engine (eslint-plugin-lwc)
 * already covers most LWC lint; these rules are the few that matter for
 * AI-generated components and that we want inside the edit loop with zero setup.
 */
const RULES = {
  'lwc-unsafe-html': 'innerHTML / outerHTML / insertAdjacentHTML assignment (XSS)',
  'lwc-eval': 'eval() or new Function()',
  'lwc-api-mutation': 'Component reassigns its own @api property',
  'lwc-hardcoded-id': 'Hard-coded Salesforce record Id',
  'lwc-apex-no-error-handling': 'Imperative Apex is called but the file never handles errors',
  'lwc-console': 'console.log left in component'
};

/** Blank out comments and string/template contents, keeping offsets. */
function maskJs(source) {
  const chars = source.split('');
  const strings = [];
  let i = 0;
  const n = source.length;
  while (i < n) {
    const c = source[i];
    if (c === '/' && source[i + 1] === '/') {
      while (i < n && source[i] !== '\n') chars[i++] = ' ';
    } else if (c === '/' && source[i + 1] === '*') {
      while (i < n && !(source[i] === '*' && source[i + 1] === '/')) {
        if (source[i] !== '\n') chars[i] = ' ';
        i++;
      }
      if (i < n) { chars[i] = ' '; chars[i + 1] = ' '; i += 2; }
    } else if (c === "'" || c === '"' || c === '`') {
      const start = i;
      let value = '';
      i++;
      while (i < n && source[i] !== c) {
        if (source[i] === '\\') { value += source[i] + (source[i + 1] || ''); chars[i] = ' '; chars[i + 1] = ' '; i += 2; continue; }
        if (c !== '`' && source[i] === '\n') break;
        value += source[i];
        if (source[i] !== '\n') chars[i] = ' ';
        i++;
      }
      strings.push({ start, value, quote: c });
      i++;
    } else i++;
  }
  return { masked: chars.join(''), strings };
}

function analyzeLwcJs(source, file = 'component.js') {
  const findings = [];
  const lineOf = lineIndex(source);
  const { masked, strings } = maskJs(source);
  const add = (rule, severity, message, offset, opts = {}) =>
    findings.push(finding(rule, severity, message, { ...opts, file, line: lineOf(offset) }));
  let m;

  const htmlRe = /\.(innerHTML|outerHTML)\s*=(?!=)|\.insertAdjacentHTML\s*\(/g;
  while ((m = htmlRe.exec(masked))) {
    add('lwc-unsafe-html', 'HIGH', `Direct HTML injection via ${m[0].replace(/[\s=(]/g, '')}.`, m.index, {
      impact: 'Unescaped data becomes markup: stored/reflected XSS. Lightning Web Security does not sanitise it for you.',
      recommendation: 'Render data through template bindings ({value}) or lightning-formatted-rich-text.'
    });
  }
  const evalRe = /\beval\s*\(|\bnew\s+Function\s*\(/g;
  while ((m = evalRe.exec(masked))) {
    add('lwc-eval', 'HIGH', 'Dynamic code execution.', m.index, {
      impact: 'Executes strings as code; blocked or unsafe under Lightning Web Security.',
      recommendation: 'Replace with explicit logic or a lookup table.'
    });
  }

  const apiProps = new Set();
  const apiRe = /@api\s+(?:get\s+|set\s+)?([A-Za-z_$][\w$]*)/g;
  while ((m = apiRe.exec(masked))) apiProps.add(m[1]);
  const setterRanges = [];
  const setterRe = /\bset\s+([A-Za-z_$][\w$]*)\s*\([^)]*\)\s*\{/g;
  while ((m = setterRe.exec(masked))) {
    let depth = 0;
    for (let j = m.index + m[0].length - 1; j < masked.length; j++) {
      if (masked[j] === '{') depth++;
      else if (masked[j] === '}' && --depth === 0) { setterRanges.push([m.index, j]); break; }
    }
  }
  for (const prop of apiProps) {
    const assignRe = new RegExp(`this\\.${prop.replace(/\$/g, '\\$')}\\s*=(?!=)`, 'g');
    while ((m = assignRe.exec(masked))) {
      if (setterRanges.some(([s, e]) => m.index > s && m.index < e)) continue;
      add('lwc-api-mutation', 'MEDIUM', `@api property '${prop}' is reassigned inside the component.`, m.index, {
        impact: 'Public properties are owned by the parent; local writes are overwritten on re-render and break one-way data flow.',
        recommendation: `Copy '${prop}' into a private tracked field, or dispatch an event so the parent updates it.`
      });
    }
  }

  for (const s of strings) {
    if (s.quote !== '`' && looksLikeSalesforceId(s.value)) {
      add('lwc-hardcoded-id', 'HIGH', `Hard-coded record Id '${s.value}'.`, s.start, {
        impact: 'Ids differ between orgs; the component breaks after deployment.',
        recommendation: 'Receive the Id via @api recordId, a wire adapter, or Custom Metadata.'
      });
    }
  }

  const apexImports = [];
  const impRe = /import\s+([A-Za-z_$][\w$]*)\s+from\s+['"]@salesforce\/apex\/[^'"]+['"]/g;
  while ((m = impRe.exec(source))) apexImports.push({ name: m[1], at: m.index });
  if (apexImports.length) {
    const wired = new Set();
    const wireRe = /@wire\s*\(\s*([A-Za-z_$][\w$]*)/g;
    while ((m = wireRe.exec(masked))) wired.add(m[1]);
    const imperative = apexImports.filter((a) => !wired.has(a.name) && new RegExp(`\\b${a.name}\\s*\\(`).test(masked));
    if (imperative.length && !/\bcatch\b/.test(masked)) {
      const first = masked.search(new RegExp(`\\b${imperative[0].name}\\s*\\(`));
      add('lwc-apex-no-error-handling', 'MEDIUM', `Imperative Apex (${imperative.map((a) => a.name).join(', ')}) without any catch/error handling.`, first, {
        impact: 'Apex exceptions become unhandled promise rejections; the user sees nothing or a spinner forever.',
        recommendation: 'Wrap awaits in try/catch (or add .catch) and surface errors with lightning/platformShowToastEvent.'
      });
    }
  }

  const consoleRe = /\bconsole\.(log|debug)\s*\(/g;
  while ((m = consoleRe.exec(masked))) {
    add('lwc-console', 'LOW', 'console.log left in component code.', m.index, {
      recommendation: 'Remove before deployment.'
    });
  }

  return sortFindings(applySuppressions(findings, source));
}

module.exports = { analyzeLwcJs, RULES, maskJs };
