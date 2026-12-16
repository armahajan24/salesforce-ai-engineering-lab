#!/usr/bin/env node
'use strict';

/**
 * sfai-impact: what references a metadata component in the local SFDX source?
 *
 *   node sfai-impact.js Account.Customer_Tier__c
 *   node sfai-impact.js AccountService --project path/to/sfdx --json
 */

const path = require('path');
const { analyzeImpact, formatImpact } = require('../lib/impact');

function main(argv) {
  const targets = [];
  let project = process.cwd();
  let json = false;
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--json') json = true;
    else if (argv[i] === '--project') project = argv[++i];
    else if (argv[i] === '-h' || argv[i] === '--help') {
      targets.length = 0;
      break;
    } else targets.push(argv[i]);
  }
  if (!targets.length) {
    console.log('Usage: sfai-impact <Object.Field__c | ClassName | FlowName | lwcName> [...] [--project dir] [--json]');
    return 2;
  }
  const reports = targets.map((t) => analyzeImpact(path.resolve(project), t));
  if (json) console.log(JSON.stringify(reports, null, 2));
  else console.log(reports.map(formatImpact).join('\n\n'));
  return 0;
}

if (require.main === module) process.exitCode = main(process.argv.slice(2));
module.exports = { main };
