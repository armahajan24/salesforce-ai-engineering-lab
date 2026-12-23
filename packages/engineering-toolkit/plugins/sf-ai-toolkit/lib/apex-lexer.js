'use strict';

/**
 * A deliberately small Apex "lexer". It does not build an AST; it produces a
 * *masked* copy of the source in which comments and string-literal contents are
 * replaced by spaces (newlines preserved), so that regex/brace scanning cannot be
 * fooled by `for (` inside a comment or `[SELECT` inside a string, while every
 * character offset (and therefore every line number) still matches the original.
 *
 * Known limits (documented in docs/KNOWN-LIMITATIONS.md): no type resolution,
 * no cross-class call graph, and only one level of intra-class method indirection.
 */

function mask(source) {
  const chars = source.split('');
  const strings = [];
  let i = 0;
  const n = source.length;
  while (i < n) {
    const c = source[i];
    const next = source[i + 1];
    if (c === '/' && next === '/') {
      while (i < n && source[i] !== '\n') chars[i++] = ' ';
    } else if (c === '/' && next === '*') {
      chars[i] = ' ';
      chars[i + 1] = ' ';
      i += 2;
      while (i < n && !(source[i] === '*' && source[i + 1] === '/')) {
        if (source[i] !== '\n') chars[i] = ' ';
        i++;
      }
      if (i < n) {
        chars[i] = ' ';
        chars[i + 1] = ' ';
        i += 2;
      }
    } else if (c === "'") {
      const start = i;
      i++;
      let value = '';
      while (i < n && source[i] !== "'" && source[i] !== '\n') {
        if (source[i] === '\\' && i + 1 < n) {
          value += source[i] + source[i + 1];
          chars[i] = ' ';
          chars[i + 1] = ' ';
          i += 2;
          continue;
        }
        value += source[i];
        chars[i] = ' ';
        i++;
      }
      strings.push({ start, end: i, value });
      i++; // closing quote (kept)
    } else {
      i++;
    }
  }
  return { masked: chars.join(''), strings };
}

/** Index of the bracket that closes the one at `openIdx`, or -1. */
function matchBracket(text, openIdx) {
  const open = text[openIdx];
  const close = { '{': '}', '(': ')', '[': ']' }[open];
  if (!close) return -1;
  let depth = 0;
  for (let i = openIdx; i < text.length; i++) {
    if (text[i] === open) depth++;
    else if (text[i] === close) {
      depth--;
      if (depth === 0) return i;
    }
  }
  return -1;
}

function skipWs(text, i) {
  while (i < text.length && /\s/.test(text[i])) i++;
  return i;
}

/** End offset of the single statement starting at `i` (handles nested blocks). */
function statementEnd(text, i) {
  let depthParen = 0;
  for (let j = i; j < text.length; j++) {
    const c = text[j];
    if (c === '(' || c === '[') depthParen++;
    else if (c === ')' || c === ']') depthParen--;
    else if (c === '{' && depthParen === 0) {
      const close = matchBracket(text, j);
      if (close === -1) return text.length;
      // a block statement such as `if (x) { ... }` ends at its brace unless followed by else
      const after = skipWs(text, close + 1);
      if (/^else\b/.test(text.slice(after, after + 5))) {
        j = after + 3;
        continue;
      }
      return close + 1;
    } else if (c === ';' && depthParen === 0) return j + 1;
  }
  return text.length;
}

/**
 * Find every loop body as a [start, end) range of offsets.
 * The *header* of a for-loop (e.g. `for (Account a : [SELECT ...])`) is excluded,
 * because a SOQL for-loop's query runs once, not per iteration.
 */
function findLoops(masked) {
  const loops = [];
  const re = /\b(for|while|do)\b/g;
  let m;
  while ((m = re.exec(masked))) {
    const kw = m[1];
    let i = skipWs(masked, m.index + kw.length);
    if (kw === 'do') {
      if (masked[i] !== '{') continue;
      const close = matchBracket(masked, i);
      if (close !== -1) loops.push({ kind: 'do', start: i, end: close, keywordAt: m.index });
      continue;
    }
    if (masked[i] !== '(') continue;
    const headerClose = matchBracket(masked, i);
    if (headerClose === -1) continue;
    let b = skipWs(masked, headerClose + 1);
    if (masked[b] === ';') continue; // `while (x);` tail of a do-while, or an empty loop
    if (masked[b] === '{') {
      const close = matchBracket(masked, b);
      if (close !== -1) loops.push({ kind: kw, start: b, end: close, keywordAt: m.index });
    } else {
      // braceless body: start at the header's ')' so the first token of the body counts as inside
      loops.push({ kind: kw, start: headerClose, end: statementEnd(masked, b), keywordAt: m.index });
    }
  }
  return loops;
}

function inAny(ranges, offset) {
  return ranges.find((r) => offset > r.start && offset < r.end) || null;
}

/** Inline SOQL/SOSL: `[SELECT ...]` / `[FIND ...]`. */
function findInlineQueries(masked) {
  const out = [];
  const re = /\[\s*(SELECT|FIND)\b/gi;
  let m;
  while ((m = re.exec(masked))) {
    const close = matchBracket(masked, m.index);
    out.push({ kind: m[1].toUpperCase() === 'FIND' ? 'sosl' : 'soql', start: m.index, end: close === -1 ? m.index : close });
  }
  return out;
}

const NOT_METHOD = new Set(['if', 'for', 'while', 'switch', 'catch', 'return', 'new', 'else', 'do', 'try', 'when', 'on']);

/**
 * Method declarations: `<modifiers> <Type> name(<params>) {`.
 * Returns name and body range. Constructors are included (harmless).
 */
function findMethods(masked) {
  const out = [];
  const re = /([A-Za-z_][\w<>,\s\[\]\.]*?)\s+([A-Za-z_]\w*)\s*\(([^()]*)\)\s*(?:throws\s+[\w,\s\.]+)?\{/g;
  let m;
  while ((m = re.exec(masked))) {
    const name = m[2];
    const typePart = m[1].trim().split(/\s+/).pop();
    if (NOT_METHOD.has(name) || NOT_METHOD.has(typePart)) continue;
    const braceAt = m.index + m[0].length - 1;
    const close = matchBracket(masked, braceAt);
    if (close === -1) continue;
    out.push({ name, start: braceAt, end: close, declAt: m.index + m[0].indexOf(name) });
  }
  return out;
}

module.exports = { mask, matchBracket, findLoops, inAny, findInlineQueries, findMethods, skipWs, statementEnd };
