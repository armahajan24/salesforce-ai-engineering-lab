#!/usr/bin/env node
'use strict';

/**
 * PostToolUse(Write|Edit|MultiEdit) hook. Runs the matching deterministic
 * analyzer on the file Claude just wrote. If findings at or above
 * `hookFeedbackSeverity` exist, prints them to stderr and exits 2: Claude Code
 * then feeds stderr back to the model, which fixes the code in the same turn.
 * (PostToolUse cannot undo the write; exit 2 is a feedback channel, not a block.)
 */

const fs = require('fs');
const path = require('path');
const { analyzeFile } = require('../lib/scan');
const { atLeast } = require('../lib/core');
const { loadToolkitConfig } = require('../lib/config');

function readStdin() {
  return new Promise((resolve) => {
    let data = '';
    process.stdin.setEncoding('utf8');
    process.stdin.on('data', (c) => (data += c));
    process.stdin.on('end', () => resolve(data));
  });
}

(async () => {
  let payload;
  try {
    payload = JSON.parse(await readStdin());
  } catch {
    process.exit(0);
  }
  const input = (payload && payload.tool_input) || {};
  let file = input.file_path || input.path;
  if (!file) process.exit(0);
  if (!path.isAbsolute(file)) file = path.resolve(payload.cwd || process.cwd(), file);
  if (!fs.existsSync(file)) process.exit(0);
  try {
    const { config } = loadToolkitConfig(path.dirname(file));
    const result = analyzeFile(file);
    if (!result) process.exit(0);
    const findings = result.findings.filter(
      (f) => atLeast(f.severity, config.hookFeedbackSeverity) && !config.disabledRules.includes(f.rule)
    );
    if (!findings.length) process.exit(0);
    const lines = findings.map(
      (f) => `- ${f.severity} ${f.line ? 'line ' + f.line + ' ' : ''}[${f.rule}] ${f.message}${f.recommendation ? '\n  fix: ' + f.recommendation : ''}`
    );
    process.stderr.write(
      `[sf-ai-toolkit] ${result.analyzer} analyzer found ${findings.length} issue(s) in ${path.basename(file)}. ` +
        `Fix them now (or add '// sfai-ignore <rule> -- reason' if intentional):\n${lines.join('\n')}\n`
    );
    process.exit(2);
  } catch (err) {
    process.stderr.write(`[sf-ai-toolkit] analyzer error on ${file}: ${err.message}\n`);
    process.exit(0);
  }
})();
