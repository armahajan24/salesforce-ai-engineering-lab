#!/usr/bin/env node
'use strict';

/**
 * sfai-preflight: local deployment checks + the exact RunSpecifiedTests command.
 *
 *   node sfai-preflight.js                       # project = cwd
 *   node sfai-preflight.js --project dir --source-dir force-app/main/default/classes --json
 */

const path = require('path');
const { preflight } = require('../lib/preflight');
const { atLeast } = require('../lib/core');

function main(argv) {
  let project = process.cwd();
  const sourceDirs = [];
  let json = false;
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--project') project = argv[++i];
    else if (argv[i] === '--source-dir') sourceDirs.push(argv[++i]);
    else if (argv[i] === '--json') json = true;
    else if (argv[i] === '-h' || argv[i] === '--help') {
      console.log('Usage: sfai-preflight [--project dir] [--source-dir dir ...] [--json]');
      return 0;
    }
  }
  const r = preflight(path.resolve(project), { sourceDirs });
  if (json) console.log(JSON.stringify(r, null, 2));
  else {
    console.log(`Apex: ${r.apexClasses.length} class/trigger(s), ${r.testClasses.length} test class(es)`);
    for (const f of r.findings) console.log(`  ${f.severity.padEnd(8)} [${f.rule}] ${f.message}`);
    if (!r.findings.length) console.log('  No preflight findings.');
    if (r.command) console.log(`\nValidate with:\n  ${r.command}`);
  }
  return r.findings.some((f) => atLeast(f.severity, 'HIGH')) ? 1 : 0;
}

if (require.main === module) process.exitCode = main(process.argv.slice(2));
module.exports = { main };
