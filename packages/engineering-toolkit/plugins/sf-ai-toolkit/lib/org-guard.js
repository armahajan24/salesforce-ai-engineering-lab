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

const { tokenize, splitSegments, sfInvocation, sfInvocations, flagValue } = require('./sf-command');

// Topics whose commands talk to an org and therefore need an explicit target.
const ORG_TOPICS = [
  ['project', 'deploy'], ['project', 'retrieve'], ['project', 'delete'], ['project', 'reset'],
  ['apex', 'run'], ['apex', 'test'], ['apex', 'get'], ['apex', 'tail'], ['apex', 'list'],
  ['data'], ['org', 'open'], ['org', 'display'], ['org', 'delete'], ['org', 'assign'], ['org', 'generate'],
  ['org', 'list', 'metadata'], ['org', 'list', 'metadata-types'], ['org', 'list', 'users'],
  ['sobject'], ['schema'], ['limits'], ['package', 'install'], ['package', 'uninstall'],
  ['agent', 'publish'], ['agent', 'activate'], ['agent', 'deactivate'], ['agent', 'preview'], ['agent', 'test'],
  ['agent', 'retrieve'], ['api', 'request'], ['force']
];

const TARGET_FLAGS = ['--target-org', '-o', '-u', '--targetusername'];
const HUB_FLAGS = ['--target-dev-hub', '-v'];

function matchesTopic(words) {
  return ORG_TOPICS.some((t) => t.every((w, i) => words[i] === w));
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

    if (config.blockDefaultOrgChange && words[0] === 'config' && (words[1] === 'set' || words[1] === 'unset') &&
        args.some((a) => /^target-(org|dev-hub)\b/i.test(a))) {
      reasons.push(`'${cmd} target-org' changes the CLI default org. Toolkit policy: pass --target-org on each command instead.`);
      continue;
    }
    if (config.blockScratchOrgs && words[0] === 'org' && words[1] === 'create' && words[2] === 'scratch') {
      reasons.push(`Scratch org creation is disabled for this project (.sfai.json blockScratchOrgs).`);
      continue;
    }

    const target = flagValue(args, TARGET_FLAGS) || env.SF_TARGET_ORG || env.SFDX_DEFAULTUSERNAME || null;
    const hub = flagValue(args, HUB_FLAGS) || env.SF_TARGET_DEV_HUB || null;
    const orgCommand = matchesTopic(words);

    if (orgCommand && !target && config.requireExplicitTargetOrg) {
      reasons.push(`'${cmd}' has no --target-org. Implicit default orgs are blocked so the agent cannot hit the wrong org; add --target-org <alias>.`);
    }
    for (const [label, value] of [['target org', target], ['dev hub', hub]]) {
      if (value && allowed.length && !allowed.includes(value.toLowerCase())) {
        reasons.push(`${label} '${value}' is not in the project allowlist (${config.allowedOrgs.join(', ')}). Refusing '${cmd}'.`);
      }
    }
    if (config.blockRunAllTests) {
      const level = flagValue(args, ['--test-level', '-l']);
      if (level && /^(RunAllTestsInOrg|RunLocalTests)$/i.test(level)) {
        reasons.push(`--test-level ${level} runs tests you do not own on a shared org. Use RunSpecifiedTests with --tests <YourTestClass>.`);
      }
    }
  }
  return { allow: reasons.length === 0, reasons };
}

module.exports = { evaluate, evaluateArgs, tokenize, splitSegments, sfInvocation };
