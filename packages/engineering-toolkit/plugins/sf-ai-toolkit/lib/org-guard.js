'use strict';

/**
 * Org guard policy: decides whether a shell command may run, by parsing every
 * `sf` / `sfdx` invocation in it. Pure function so it can be unit-tested
 * without spawning a hook process.
 *
 * Complements (does not replace) the official salesforce-development plugin's
 * deploy gates: those protect *production*; this enforces a per-project
 * *allowlist* of org aliases, which is what you need when the same machine is
 * authenticated to employer/client orgs that an agent must never touch.
 */

const { tokenize, splitSegments, sfInvocation, sfInvocations, flagValues } = require('./sf-command');

// Commands that never contact an org. Everything else needs an explicit target: a new or unknown command is
// checked by default. The CLI accepts its words in any order (`sf query data`), so order is ignored here too.
const LOCAL_PREFIXES = [
  'version', 'help', 'plugins', 'autocomplete', 'commands', 'which', 'doctor', 'whatsnew', 'telemetry', 'code-analyzer', 'scanner',
  'config get', 'config list', 'config set', 'config unset', 'alias list', 'alias set', 'alias unset',
  'org login', 'org list auth', 'auth list', 'project generate', 'project convert', 'project list ignored', 'apex generate', 'lightning generate',
  'schema generate', 'static-resource generate', 'visualforce generate', 'analytics generate', 'flexipage generate', 'template generate'
].map((c) => c.split(' ').sort().join(' '));
const LOCAL_EXACT = ['', 'org list', 'update', 'search', 'info'].map((c) => c.split(' ').sort().join(' '));

const TARGET_FLAGS = ['--target-org', '-o', '-u', '--targetusername', '--from-org'];
const HUB_FLAGS = ['--target-dev-hub', '--targetdevhubusername'];

const firstWords = (words, n) => words.slice(0, n).sort().join(' ');
const isCommand = (words, command) => firstWords(words, command.split(' ').length) === command.split(' ').sort().join(' ');

function isLocal(words, args) {
  if (args.some((a) => a === '--help' || a === '-h' || a === '--version')) return true;
  return LOCAL_EXACT.includes([...words].sort().join(' ')) || LOCAL_PREFIXES.some((c) => firstWords(words, c.split(' ').length) === c);
}

function evaluate(command, config) {
  return evaluateInvocations(sfInvocations(command), config);
}

/** Same policy for callers that already hold an argv array (no shell involved). */
function evaluateArgs(args, config, env = {}) {
  return evaluateInvocations([{ ...sfInvocation(['sf', ...args]), env }], config);
}

function evaluateInvocations(invocations, config) {
  const reasons = [];
  const allowed = (config.allowedOrgs || []).map((o) => o.toLowerCase());
  for (const { args, words, env } of invocations) {
    const cmd = `sf ${words.join(' ')}`;

    const login = isCommand(words, 'org login') || isCommand(words, 'org create') || words.includes('auth');
    const configChange = (isCommand(words, 'config set') || isCommand(words, 'config unset')) &&
      args.some((a) => /^(target-(org|dev-hub)|default(devhub)?username)\b/i.test(a));
    const setsDefault = login && args.some((a) => /^--set-?default/i.test(a) || a === '-s' || a === '-d');
    if (config.blockDefaultOrgChange && (configChange || setsDefault)) {
      reasons.push(`'${cmd}' changes the CLI default org. Toolkit policy: pass --target-org on each command instead.`);
      continue;
    }
    if (config.blockScratchOrgs && isCommand(words, 'org create scratch')) {
      reasons.push(`Scratch org creation is disabled for this project (.sfai.json blockScratchOrgs).`);
      continue;
    }
    // An allowlisted alias is only as good as the org behind it.
    const aliases = isCommand(words, 'alias set') || isCommand(words, 'alias unset')
      ? args.map((a) => a.split('=')[0])
      : login ? flagValues(args, ['--alias', '-a', '--setalias']) : [];
    const repointed = aliases.find((a) => allowed.includes(a.toLowerCase()));
    if (repointed) {
      reasons.push(`'${cmd}' could point the allowlisted alias '${repointed}' to another org. A person has to do this in their own terminal.`);
      continue;
    }

    let targets = flagValues(args, TARGET_FLAGS);
    if (!targets.length) targets = [env.SF_TARGET_ORG || env.SFDX_DEFAULTUSERNAME].filter(Boolean);
    const usesHub = words.includes('package') || words.includes('org');
    let hubs = flagValues(args, usesHub ? [...HUB_FLAGS, '-v'] : HUB_FLAGS); // elsewhere -v is --values
    if (!hubs.length && env.SF_TARGET_DEV_HUB) hubs = [env.SF_TARGET_DEV_HUB];

    if (!isLocal(words, args) && !targets.length && !(usesHub && hubs.length) && config.requireExplicitTargetOrg) {
      reasons.push(`'${cmd}' has no --target-org. Implicit default orgs are blocked so the agent cannot hit the wrong org; add --target-org <alias>.`);
    }
    for (const [label, values] of [['target org', targets], ['dev hub', hubs]]) {
      for (const value of new Set(values)) {
        if (allowed.length && !allowed.includes(value.toLowerCase())) {
          reasons.push(`${label} '${value}' is not in the project allowlist (${config.allowedOrgs.join(', ')}). Refusing '${cmd}'.`);
        }
      }
    }
    if (config.blockRunAllTests) {
      const level = flagValues(args, ['--test-level', '-l']).find((l) => /^(RunAllTestsInOrg|RunLocalTests)$/i.test(l));
      if (level) {
        reasons.push(`--test-level ${level} runs tests you do not own on a shared org. Use RunSpecifiedTests with --tests <YourTestClass>.`);
      }
    }
  }
  return { allow: reasons.length === 0, reasons };
}

module.exports = { evaluate, evaluateArgs, tokenize, splitSegments, sfInvocation };
