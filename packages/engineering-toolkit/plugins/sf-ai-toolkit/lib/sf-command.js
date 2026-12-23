'use strict';

/**
 * The one Salesforce CLI command-line parser used across the lab: the toolkit's org guard, the
 * architecture advisor's read-only policy and the shared sf runner all go through it. It lives in
 * the plugin because an installed Claude Code plugin is copied on its own and must be self-contained.
 *
 * Splitting is quote-aware (a `;` or `|` inside a quoted SOQL string is not a new command) and also
 * looks inside `$(...)`, backticks and `bash -c "..."`-style wrappers, so a guarded command cannot
 * hide in a substitution.
 */

// Commands that only mention or print what follows. Anything else in front of `sf` (timeout, xargs, npx -y, `do`, ...)
// is taken to run it: an unknown wrapper must not hide a call.
const PASSIVE = new Set(['echo', 'printf', 'grep', 'rg', 'cat', 'ls', 'which', 'where', 'where.exe', 'type', 'man', 'head', 'tail', 'sed', 'awk',
  'git', 'gh', 'npm', 'cd', 'mkdir', 'rm', 'cp', 'mv', 'touch', 'for', 'select', 'case', '#', 'write-output', 'write-host', 'get-command', 'select-string']);
const EVALS = new Set(['eval', 'iex', 'invoke-expression']);
const SHELLS = /^(bash|sh|zsh|cmd|powershell|pwsh)(\.exe)?$/i;

function tokenize(segment) {
  const tokens = [];
  let cur = '';
  let quote = null;
  let has = false;
  for (let i = 0; i < segment.length; i++) {
    const ch = segment[i];
    if (quote) {
      if (ch === '\\' && quote === '"' && (segment[i + 1] === '"' || segment[i + 1] === '\\')) cur += segment[++i];
      else if (ch === quote) quote = null;
      else cur += ch;
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      has = true;
    } else if (/\s/.test(ch)) {
      if (has || cur) tokens.push(cur);
      cur = '';
      has = false;
    } else {
      cur += ch;
      has = true;
    }
  }
  if (has || cur) tokens.push(cur);
  return tokens;
}

/** Top-level command segments, plus the contents of every command substitution. */
function splitSegments(command) {
  const out = [];
  let cur = '';
  let quote = null;
  const flush = () => {
    if (cur.trim()) out.push(cur.trim());
    cur = '';
  };
  for (let i = 0; i < command.length; i++) {
    const ch = command[i];
    if (quote !== "'") {
      if (ch === '$' && command[i + 1] === '(') {
        let depth = 1;
        let j = i + 2;
        while (j < command.length && depth) {
          if (command[j] === '(') depth++;
          else if (command[j] === ')') depth--;
          j++;
        }
        out.push(...splitSegments(command.slice(i + 2, depth ? j : j - 1)));
        cur += 'SUBSTITUTION';
        i = j - 1;
        continue;
      }
      if (ch === '`') {
        const end = command.indexOf('`', i + 1);
        const stop = end < 0 ? command.length : end;
        out.push(...splitSegments(command.slice(i + 1, stop)));
        cur += 'SUBSTITUTION';
        i = stop;
        continue;
      }
    }
    if (quote) {
      if (ch === '\\' && quote === '"') cur += command[i++];
      else if (ch === quote) quote = null;
      cur += command[i] ?? '';
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      cur += ch;
    } else if (ch === '\\' && /\r?\n/.test(command.slice(i + 1, i + 3))) {
      i += command[i + 1] === '\r' ? 2 : 1; // line continuation
      cur += ' ';
    } else if (ch === ';' || ch === '|' || ch === '\n') {
      flush();
    } else if (ch === '&' && (command[i + 1] === '&' || (cur.trim() && !/[<>]$/.test(cur)))) {
      if (command[i + 1] === '&') i++;
      flush();
    } else cur += ch;
  }
  flush();
  return out;
}

/**
 * Locate the sf/sfdx executable in one segment, skipping env assignments and runners.
 * Returns null when the segment is not an sf call; `{ nested: '...' }` for `bash -c "<command>"`.
 */
function sfInvocation(tokens) {
  const env = {};
  const exeOf = (t) => (t || '').replace(/^[({&]+/, '').replace(/\\/g, '/').split('/').pop();
  const isSf = (t) => /^(sf|sfdx)(\.cmd|\.exe|\.js|\.bat|\.ps1)?$/i.test(exeOf(t)) || t === '@salesforce/cli';
  const comment = tokens.findIndex((t) => t.startsWith('#'));
  if (comment >= 0) tokens = tokens.slice(0, comment);
  let i = 0;
  for (; i < tokens.length; i++) {
    const t = tokens[i];
    if (isSf(t)) break;
    if (/^[A-Za-z_][A-Za-z0-9_]*=/.test(t)) {
      const at = t.indexOf('=');
      env[t.slice(0, at)] = t.slice(at + 1);
      continue;
    }
    const exe = exeOf(t).toLowerCase();
    if (PASSIVE.has(exe) && !(exe === 'npm' && /^(exec|x)$/.test(tokens[i + 1] || ''))) return null;
    if (SHELLS.test(exe)) {
      const at = tokens.findIndex((x, k) => k > i && /^(-[a-z]*c|\/c|-command)$/i.test(x));
      return at > 0 && tokens[at + 1] ? { nested: tokens.slice(at + 1).join(' '), env, args: [], words: [] } : null;
    }
    if (EVALS.has(exe)) return { nested: tokens.slice(i + 1).join(' '), env, args: [], words: [] };
  }
  if (i >= tokens.length) return null;
  const args = tokens.slice(i + 1);
  const words = [];
  for (const a of args) {
    if (a.startsWith('-')) break;
    words.push(a.toLowerCase());
  }
  if (words.length === 1 && words[0].includes(':')) words.splice(0, 1, ...words[0].split(':'));
  return { env, args, words, legacy: /^sfdx/i.test(exeOf(tokens[i])) };
}

/** Every sf/sfdx invocation in a shell command line, including nested ones. */
function sfInvocations(command, depth = 0) {
  const out = [];
  for (const segment of splitSegments(String(command))) {
    const inv = sfInvocation(tokenize(segment));
    if (!inv) continue;
    if (inv.nested) {
      if (depth < 5) out.push(...sfInvocations(inv.nested, depth + 1));
      else out.push({ segment, args: [], words: ['(nested too deeply to check)'], env: {} });
    } else out.push({ segment, ...inv });
  }
  return out;
}

/**
 * Every value given for a flag, in order. The CLI uses the last one, so a policy has to look at all of them.
 * Covers `--flag value`, `--flag=value`, `-o value` and the attached form `-ovalue`.
 */
function flagValues(args, names) {
  const out = [];
  for (let i = 0; i < args.length; i++) {
    for (const n of names) {
      if (args[i] === n) {
        if (args[i + 1] !== undefined && !args[i + 1].startsWith('-')) out.push(args[i + 1]);
      } else if (args[i].startsWith(n + '=')) out.push(args[i].slice(n.length + 1));
      else if (/^-[a-z]$/i.test(n) && args[i].startsWith(n)) out.push(args[i].slice(2));
    }
  }
  return out;
}

const flagValue = (args, names) => flagValues(args, names).at(-1) ?? null;

module.exports = { tokenize, splitSegments, sfInvocation, sfInvocations, flagValue, flagValues };
