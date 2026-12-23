#!/usr/bin/env node
'use strict';

const fs = require('fs');
const path = require('path');
const { buildFlowModel } = require('../lib/flow/flow-model');
const { analyze, score } = require('../lib/flow/rules');
const { loadConfig } = require('../lib/flow/config');

function expandGlobArg(arg) {
  // No glob dependency: support a simple "**/*.flow-meta.xml"-style pattern
  // by walking the filesystem ourselves when the arg contains * or **.
  if (!arg.includes('*')) return [arg];

  const parts = arg.split(/[\\/]/);
  const anchorIdx = parts.findIndex((p) => p.includes('*'));
  const baseDir = anchorIdx <= 0 ? '.' : parts.slice(0, anchorIdx).join(path.sep) || '.';
  const patternTail = parts.slice(anchorIdx).join('/');
  const regex = new RegExp(
    '^' +
      patternTail
        .split('/')
        .map((seg) =>
          seg === '**'
            ? '.*'
            : seg.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '[^/]*')
        )
        .join('/') +
      '$'
  );

  const results = [];
  function walk(dir, relBase) {
    let entries;
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      const abs = path.join(dir, entry.name);
      const rel = relBase ? `${relBase}/${entry.name}` : entry.name;
      if (entry.isDirectory()) {
        walk(abs, rel);
      } else if (regex.test(rel.replace(/\\/g, '/'))) {
        results.push(abs);
      }
    }
  }
  walk(baseDir, '');
  return results;
}

function parseArgs(argv) {
  const files = [];
  let json = false;
  let failOn = 'CRITICAL,HIGH';
  for (const arg of argv) {
    if (arg === '--json') json = true;
    else if (arg.startsWith('--fail-on=')) failOn = arg.slice('--fail-on='.length);
    else files.push(...expandGlobArg(arg));
  }
  return { files, json, failOnSeverities: failOn.split(',').map((s) => s.trim().toUpperCase()) };
}

function analyzeFile(filePath, config) {
  const xmlText = fs.readFileSync(filePath, 'utf8');
  const model = buildFlowModel(xmlText);
  const findings = analyze(model, config);
  return { filePath, findings, score: score(findings) };
}

function printHumanReport(result) {
  const errorCount = result.findings.filter((f) => f.severity === 'CRITICAL').length;
  const warnCount = result.findings.length - errorCount;
  console.log('Flow Analysis');
  console.log(`File: ${result.filePath}`);
  console.log(`Score: ${result.score}/100`);
  console.log(`Errors: ${errorCount}`);
  console.log(`Warnings: ${warnCount}`);
  for (const f of result.findings) {
    console.log('');
    console.log(f.severity);
    console.log(f.message);
    if (f.impact) {
      console.log('Impact:');
      console.log(f.impact);
    }
    if (f.recommendation) {
      console.log('Recommendation:');
      console.log(f.recommendation);
    }
  }
  console.log('');
}

function main() {
  const argv = process.argv.slice(2);
  if (argv.length === 0 || argv.includes('-h') || argv.includes('--help')) {
    console.log('Usage: flow-check.js <file-or-glob...> [--json] [--fail-on=CRITICAL,HIGH]');
    process.exit(argv.length === 0 ? 1 : 0);
  }

  const { files, json, failOnSeverities } = parseArgs(argv);
  const anyGlobArg = argv.some((a) => a.includes('*'));
  if (files.length === 0) {
    if (anyGlobArg) {
      // A glob matching nothing (e.g. a package dir with no Flows yet) isn't
      // an error - there's simply nothing to check.
      console.log('No Flow metadata files matched - nothing to check.');
      process.exit(0);
    }
    console.error('No files matched.');
    process.exit(1);
  }

  const { config } = loadConfig(process.cwd());
  const results = files.map((f) => analyzeFile(f, config));

  if (json) {
    console.log(JSON.stringify(results, null, 2));
  } else {
    for (const result of results) printHumanReport(result);
  }

  const shouldFail = results.some((r) => r.findings.some((f) => failOnSeverities.includes(f.severity)));
  process.exit(shouldFail ? 1 : 0);
}

if (require.main === module) {
  try {
    main();
  } catch (err) {
    console.error(`flow-check: ${err.message}`);
    process.exit(2);
  }
}

module.exports = { analyzeFile };
