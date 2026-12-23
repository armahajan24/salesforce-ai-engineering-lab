#!/usr/bin/env node
'use strict';

/**
 * PreToolUse hook for shell tools. Reads the hook payload from stdin; if the command runs
 * an `sf` org command that violates .sfai.json policy, exits 2 so Claude Code
 * blocks the call and shows the reason to the model.
 * A command that does not mention sf always passes. For the rest it fails CLOSED: a policy
 * violation, an unreadable .sfai.json and an internal error all block the call.
 */

const { evaluate } = require('../lib/org-guard');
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
  const command = payload && payload.tool_input && payload.tool_input.command;
  if (!command || !/\bsf(dx)?\b/i.test(command)) process.exit(0);
  try {
    const { config, error } = loadToolkitConfig(payload.cwd || process.cwd());
    if (error) throw new Error(`${error}. Fix the file before running sf commands.`);
    const { allow, reasons } = evaluate(command, config);
    if (allow) process.exit(0);
    process.stderr.write(`[sf-ai-toolkit org-guard] Blocked:\n- ${reasons.join('\n- ')}\n`);
    process.exit(2);
  } catch (err) {
    process.stderr.write(`[sf-ai-toolkit org-guard] cannot check this command, so it is blocked: ${err.message}\n`);
    process.exit(2);
  }
})();
