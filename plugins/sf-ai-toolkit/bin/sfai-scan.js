#!/usr/bin/env node
'use strict';

/**
 * sfai-scan: run every deterministic analyzer (Apex, LWC, Flow, Permission Sets)
 * over files or directories. No LLM, no network, no org.
 *
 *   node sfai-scan.js force-app                     # human report
 *   node sfai-scan.js force-app --json              # machine-readable
 *   node sfai-scan.js force-app --fail-on HIGH      # exit 1 if any HIGH/CRITICAL
 */

const path = require('path');
const { scanPaths } = require('../lib/scan');
const { formatText, atLeast, SEVERITIES } = require('../lib/core');
const { loadToolkitConfig } = require('../lib/config');

function main(argv) {
  if (!argv.length || argv.includes('-h') || argv.includes('--help')) {
    console.log('Usage: sfai-scan <file-or-dir...> [--json] [--fail-on CRITICAL|HIGH|MEDIUM|LOW|INFO] [--min-severity LEVEL]');
    return argv.length ? 0 : 2;
  }
  const opts = { json: false, failOn: null, min: 'INFO' };
  const targets = [];
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--json') opts.json = true;
    else if (a === '--fail-on') opts.failOn = String(argv[++i]).toUpperCase();
    else if (a.startsWith('--fail-on=')) opts.failOn = a.split('=')[1].toUpperCase();
    else if (a === '--min-severity') opts.min = String(argv[++i]).toUpperCase();
    else if (a.startsWith('--min-severity=')) opts.min = a.split('=')[1].toUpperCase();
    else targets.push(a);
  }
  for (const s of [opts.failOn, opts.min]) {
    if (s && !SEVERITIES.includes(s)) {
      console.error(`Unknown severity '${s}'. Use one of ${SEVERITIES.join(', ')}.`);
      return 2;
    }
  }
  const { config, error } = loadToolkitConfig(path.resolve(targets[0] || '.'));
  if (error) console.error(error);
  let results;
  try {
    results = scanPaths(targets, { disabledRules: config.disabledRules });
  } catch (err) {
    console.error(`sfai-scan: ${err.message}`);
    return 2;
  }
  for (const r of results) r.findings = r.findings.filter((f) => atLeast(f.severity, opts.min));
  if (opts.json) {
    process.stdout.write(JSON.stringify({ tool: 'sfai-scan', version: require('../package.json').version, results }, null, 2) + '\n');
  } else {
    console.log(formatText(results));
  }
  if (opts.failOn && results.some((r) => r.findings.some((f) => atLeast(f.severity, opts.failOn)))) return 1;
  if (results.some((r) => r.error)) return 2;
  return 0;
}

if (require.main === module) process.exitCode = main(process.argv.slice(2));
module.exports = { main };
