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

const RUNNERS = new Set(['npx', 'call', '&', 'exec', 'command', 'time', 'nohup', 'sudo', 'env']);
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
  let i = 0;
  for (; i < tokens.length; i++) {
    const t = tokens[i];
    if (/^[A-Za-z_][A-Za-z0-9_]*=/.test(t)) {
      const at = t.indexOf('=');
      env[t.slice(0, at)] = t.slice(at + 1);
    } else if (!RUNNERS.has(t) && t !== '(' && t !== '{') break;
  }
  const bin = (tokens[i] || '').replace(/^[({]+/, '').replace(/\\/g, '/');
  const exe = bin.split('/').pop();
  if (SHELLS.test(exe)) {
    const at = tokens.findIndex((t, k) => k > i && /^(-[a-z]*c|\/c|-command)$/i.test(t));
    if (at > 0 && tokens[at + 1]) return { nested: tokens.slice(at + 1).join(' '), env, args: [], words: [] };
    return null;
  }
  const isSf = /^(sf|sfdx)(\.cmd|\.exe|\.js|\.bat)?$/i.test(exe);
  if (!isSf && bin !== '@salesforce/cli') return null;
  const args = tokens.slice(i + 1);
  const words = [];
  for (const a of args) {
    if (a.startsWith('-')) break;
    words.push(a.toLowerCase());
  }
  if (words.length === 1 && words[0].includes(':')) words.splice(0, 1, ...words[0].split(':'));
  return { env, args, words, legacy: /^sfdx/i.test(exe) };
}

/** Every sf/sfdx invocation in a shell command line, including nested ones. */
function sfInvocations(command, depth = 0) {
  const out = [];
  for (const segment of splitSegments(String(command))) {
    const inv = sfInvocation(tokenize(segment));
    if (!inv) continue;
    if (inv.nested) {
      if (depth < 3) out.push(...sfInvocations(inv.nested, depth + 1));
    } else out.push({ segment, ...inv });
  }
  return out;
}

function flagValue(args, names) {
  for (let i = 0; i < args.length; i++) {
    for (const n of names) {
      if (args[i] === n && args[i + 1] !== undefined && !args[i + 1].startsWith('-')) return args[i + 1];
      if (args[i].startsWith(n + '=')) return args[i].slice(n.length + 1);
    }
  }
  return null;
}

module.exports = { tokenize, splitSegments, sfInvocation, sfInvocations, flagValue };
