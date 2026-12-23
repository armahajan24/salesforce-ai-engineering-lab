// Zero-dependency static checks for Flow metadata. Rule FL001 is the one that matters here:
// a DML element (recordCreates/recordUpdates/recordDeletes) without a faultConnector, unless
// the element is itself a fault handler (the target of some faultConnector).
//   node framework/flow-lint/flow-lint.mjs <dir-or-file> [--json]
import fs from 'node:fs';
import path from 'node:path';

function elements(xml, tag) {
  const out = [];
  const re = new RegExp(`<${tag}>([\\s\\S]*?)</${tag}>`, 'g');
  let m;
  while ((m = re.exec(xml))) {
    const body = m[1];
    const name = (body.match(/<name>([^<]+)<\/name>/) || [])[1];
    const line = xml.slice(0, m.index).split('\n').length;
    out.push({ tag, name, body, line });
  }
  return out;
}

export function lintFlow(xml, file = '') {
  const findings = [];
  const dml = ['recordCreates', 'recordUpdates', 'recordDeletes'].flatMap((t) => elements(xml, t));
  const faultTargets = new Set([...xml.matchAll(/<faultConnector>\s*<targetReference>([^<]+)<\/targetReference>/g)].map((m) => m[1]));
  for (const e of dml) {
    if (!/<faultConnector>/.test(e.body) && !faultTargets.has(e.name)) {
      findings.push({ rule: 'FL001', severity: 'high', file, line: e.line, element: e.name, message: `${e.tag} '${e.name}' has no fault path; a DML failure will roll back the triggering save.` });
    }
  }
  if (/<triggerType>RecordAfterSave<\/triggerType>/.test(xml)) {
    const obj = (xml.match(/<start>[\s\S]*?<object>([^<]+)<\/object>/) || [])[1];
    for (const e of elements(xml, 'recordUpdates')) {
      if (new RegExp(`<object>${obj}</object>`).test(e.body) && /\$Record\.Id/.test(e.body)) {
        findings.push({ rule: 'FL002', severity: 'low', file, line: e.line, element: e.name, message: `After-save flow updates its own triggering record (${obj}); a before-save flow is cheaper for same-record field updates.` });
      }
    }
  }
  return findings;
}

if (process.argv[1] && process.argv[1].endsWith('flow-lint.mjs')) {
  const target = process.argv[2];
  const files = fs.statSync(target).isDirectory() ? fs.readdirSync(target).filter((f) => f.endsWith('.flow-meta.xml')).map((f) => path.join(target, f)) : [target];
  const all = files.flatMap((f) => lintFlow(fs.readFileSync(f, 'utf8'), f.split(path.sep).join('/')));
  if (process.argv.includes('--json')) console.log(JSON.stringify(all, null, 2));
  else for (const f of all) console.log(`${f.severity.toUpperCase()} ${f.rule} ${f.file}:${f.line} ${f.message}`);
  process.exitCode = all.some((f) => f.severity === 'high') ? 1 : 0;
}
