// Builds app variants from the shipped app and the ground-truth manifest.
//   shipped      : the app exactly as given to the test generators (all defects present)
//   fixed        : every defect fixed (the correct reference implementation)
//   fixed+<ID>   : fixed, with exactly one defect re-injected (single-fault variant)
// A mutation ({file, from, to, index}) can be applied on top of any variant.
import fs from 'node:fs';
import path from 'node:path';
import { ROOT, readJson, listFiles } from './util.mjs';

export const manifest = readJson(path.join(ROOT, 'defects', 'manifest.json'));
export const APP_DIR = path.join(ROOT, manifest.app);

function replaceOnce(text, from, to, where) {
  const first = text.indexOf(from);
  if (first < 0) throw new Error(`snippet not found in ${where}: ${JSON.stringify(from.slice(0, 80))}`);
  if (text.indexOf(from, first + 1) >= 0) throw new Error(`snippet not unique in ${where}`);
  return text.slice(0, first) + to + text.slice(first + from.length);
}

export function variantNames(layers) {
  const ds = manifest.defects.filter((d) => !layers || layers.includes(d.layer));
  return ['shipped', 'fixed', ...ds.map((d) => `fixed+${d.id}`)];
}

// Returns Map(relPath -> content) for every file under force-app/.
export function materialize(name, mutation) {
  const files = new Map();
  for (const rel of listFiles(path.join(APP_DIR, 'force-app'))) {
    if (rel.includes('__tests__/')) continue;
    files.set('force-app/' + rel, fs.readFileSync(path.join(APP_DIR, 'force-app', rel), 'utf8').replace(/\r\n/g, '\n'));
  }
  if (name !== 'shipped') {
    const keep = name.startsWith('fixed+') ? name.slice('fixed+'.length) : null;
    if (name !== 'fixed' && !manifest.defects.some((d) => d.id === keep)) throw new Error(`unknown variant ${name}`);
    for (const d of manifest.defects) {
      if (d.id === keep) continue;
      files.set(d.file, replaceOnce(files.get(d.file), d.buggy, d.fixed, `${d.id} ${d.file}`));
    }
  }
  if (mutation) {
    const text = files.get(mutation.file);
    let idx = -1;
    for (let i = 0; i <= mutation.index; i++) idx = text.indexOf(mutation.from, idx + 1);
    if (idx < 0) throw new Error(`mutation site not found: ${mutation.id}`);
    files.set(mutation.file, text.slice(0, idx) + mutation.to + text.slice(idx + mutation.from.length));
  }
  return files;
}

export function writeVariant(files, outDir) {
  fs.rmSync(outDir, { recursive: true, force: true });
  for (const [rel, content] of files) {
    const p = path.join(outDir, rel);
    fs.mkdirSync(path.dirname(p), { recursive: true });
    fs.writeFileSync(p, content);
  }
}

// Self-check: every buggy snippet occurs exactly once in the shipped app and the fixed app no longer contains it.
export function validateManifest() {
  const problems = [];
  const shipped = materialize('shipped');
  for (const d of manifest.defects) {
    const t = shipped.get(d.file);
    if (!t) problems.push(`${d.id}: file missing ${d.file}`);
    else if (t.split(d.buggy).length !== 2) problems.push(`${d.id}: buggy snippet occurs ${t.split(d.buggy).length - 1} times`);
  }
  try {
    for (const v of variantNames()) materialize(v);
  } catch (e) {
    problems.push(e.message);
  }
  return problems;
}

if (process.argv[1] && process.argv[1].endsWith('variants.mjs')) {
  const problems = validateManifest();
  if (problems.length) {
    console.error(problems.join('\n'));
    process.exit(1);
  }
  console.log(`manifest OK: ${manifest.defects.length} defects, variants: ${variantNames().join(', ')}`);
}
