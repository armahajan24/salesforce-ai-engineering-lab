'use strict';

const fs = require('fs');
const path = require('path');

const DEFAULTS = {
  max_elements: 40,
  naming: { variables: 'camelCase', flows: 'PascalCase' },
  require_descriptions: true,
  require_fault_paths: 'recommended',
  warn_dml_inside_loop: true,
  warn_get_inside_loop: true,
  prefer_subflows: true,
  max_decision_branches: 8
};

function coerceScalar(raw) {
  const value = raw.trim();
  if (value === 'true') return true;
  if (value === 'false') return false;
  if (/^-?\d+$/.test(value)) return parseInt(value, 10);
  return value.replace(/^["']|["']$/g, '');
}

/**
 * Deliberately minimal YAML subset parser: two levels of indentation-based
 * nesting, `key: value` pairs, `#` comments, no lists/anchors/multiline
 * strings. Enough for flow-config.yaml's shape; not a general YAML parser.
 */
function parseMinimalYaml(text) {
  const lines = text
    .split('\n')
    .map((l) => l.replace(/#.*$/, '').trimEnd())
    .filter((l) => l.trim().length > 0);

  const root = {};
  const stack = [{ indent: -1, node: root }];

  for (const line of lines) {
    const indent = line.match(/^\s*/)[0].length;
    const trimmed = line.trim();
    const colonIdx = trimmed.indexOf(':');
    if (colonIdx === -1) continue;
    const key = trimmed.slice(0, colonIdx).trim();
    const rest = trimmed.slice(colonIdx + 1).trim();

    while (stack.length > 1 && indent <= stack[stack.length - 1].indent) {
      stack.pop();
    }
    const parent = stack[stack.length - 1].node;

    if (rest === '') {
      const node = {};
      parent[key] = node;
      stack.push({ indent, node });
    } else {
      parent[key] = coerceScalar(rest);
    }
  }
  return root;
}

function deepMerge(base, override) {
  const out = { ...base };
  for (const [k, v] of Object.entries(override || {})) {
    out[k] = v && typeof v === 'object' && !Array.isArray(v) && base[k]
      ? deepMerge(base[k], v)
      : v;
  }
  return out;
}

/**
 * Walk upward from `startDir` looking for `.claude/flow-config.yaml`.
 * Falls back silently to DEFAULTS if not found or unparsable.
 */
function loadConfig(startDir) {
  let dir = path.resolve(startDir);
  for (;;) {
    const candidate = path.join(dir, '.claude', 'flow-config.yaml');
    if (fs.existsSync(candidate)) {
      try {
        const parsed = parseMinimalYaml(fs.readFileSync(candidate, 'utf8'));
        const rules = parsed.flow_rules || {};
        return { config: deepMerge(DEFAULTS, rules), source: candidate };
      } catch (err) {
        return { config: DEFAULTS, source: null, error: err.message };
      }
    }
    const parent = path.dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
  return { config: DEFAULTS, source: null };
}

module.exports = { loadConfig, DEFAULTS, parseMinimalYaml };
