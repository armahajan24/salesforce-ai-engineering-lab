#!/usr/bin/env node
// Impact of changing one or more components, from local source.
//   node scripts/impact.mjs <Object__c|Object__c.Field__c|ApexClass> [...] --project <sfdx project> [--source force-app] [--json]
import fs from 'node:fs';
import path from 'node:path';
import { analyzeChange, renderImpact } from '../src/lib/impact.mjs';

const argv = process.argv.slice(2);
const opt = (n, d) => (argv.includes(n) ? argv[argv.indexOf(n) + 1] : d);
const project = path.resolve(opt('--project', '.'));
const source = path.join(project, opt('--source', 'force-app'));
const values = new Set([opt('--project'), opt('--source')]);
const targets = argv.filter((a) => !a.startsWith('--') && !values.has(a));
if (!targets.length || !fs.existsSync(source)) {
  console.error(targets.length ? `No metadata source at ${source}. Pass --project <folder with sfdx-project.json>.` : 'Usage: impact.mjs <component> [...] --project <sfdx project> [--source force-app] [--json]');
  process.exit(2);
}
const results = analyzeChange(project, source, targets);
console.log(argv.includes('--json') ? JSON.stringify(results, null, 2) : renderImpact(results));
