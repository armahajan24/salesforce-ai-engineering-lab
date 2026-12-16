// Reads a requirement file: simple `key: value` front matter + Markdown body.

import fs from 'node:fs';

export function parseRequirement(text) {
  const m = text.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/);
  const facts = {};
  let body = text;
  if (m) {
    body = m[2];
    for (const line of m[1].split(/\r?\n/)) {
      const kv = line.match(/^\s*([A-Za-z][\w]*)\s*:\s*(.*?)\s*$/);
      if (!kv) continue;
      let v = kv[2];
      if (v === 'true') v = true;
      else if (v === 'false') v = false;
      else if (/^-?\d+(\.\d+)?$/.test(v)) v = Number(v);
      else if (v.includes(',')) v = v.split(',').map((s) => s.trim());
      facts[kv[1]] = v;
    }
  }
  return { facts, body: body.trim() };
}

export function loadRequirement(file) {
  return parseRequirement(fs.readFileSync(file, 'utf8'));
}
