'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { PLUGIN } = require('../helpers');
const { evaluate } = require(path.join(PLUGIN, 'lib', 'org-guard'));
const { DEFAULTS } = require(path.join(PLUGIN, 'lib', 'config'));

const POLICY = { ...DEFAULTS, allowedOrgs: ['DevSandboxOrg'], blockScratchOrgs: true, blockRunAllTests: true };

const cases = [
  // [command, allowed?, description]
  ['sf project deploy start --source-dir force-app --target-org DevSandboxOrg', true, 'allowlisted org'],
  ['sf project deploy start -d force-app -o devsandboxorg', true, 'alias match is case-insensitive, short flag'],
  ['sf project deploy start --target-org=DevSandboxOrg -d force-app', true, '--flag=value form'],
  ['sf project deploy start --source-dir force-app', false, 'no target org -> implicit default blocked'],
  ['sf project deploy start --source-dir force-app --target-org ClientProd', false, 'org not in allowlist'],
  ['cd app && sf apex run test --tests TkTest --target-org ClientProd --wait 10', false, 'chained command is inspected'],
  ['SF_TARGET_ORG=ClientProd sf data query -q "SELECT Id FROM Account"', false, 'env-var target is checked'],
  ['sf data query -q "SELECT Id FROM Account" -o DevSandboxOrg', true, 'data query on allowlisted org'],
  ['sf config set target-org DevSandboxOrg --global', false, 'default org change blocked'],
  ['sf config set target-org=DevSandboxOrg', false, 'default org change (= form) blocked'],
  ['sf org create scratch -f config/project-scratch-def.json -v DevSandboxOrg', false, 'scratch orgs disabled'],
  ['sf org list', true, 'local-only command needs no target'],
  ['sf code-analyzer run --workspace force-app', true, 'code analyzer without org is local'],
  ['sf apex run test --test-level RunLocalTests --target-org DevSandboxOrg', false, 'RunLocalTests blocked on shared org'],
  ['sf apex run test --test-level RunSpecifiedTests --tests TkTest --target-org DevSandboxOrg', true, 'RunSpecifiedTests allowed'],
  ['sfdx force:source:deploy -p force-app', false, 'legacy sfdx colon syntax still guarded'],
  ['npx sf org display --target-org ClientProd', false, 'npx wrapper'],
  ['git status && npm test', true, 'non-sf commands untouched'],
  ['echo "remember to run sf deploy"', true, 'sf inside a quoted echo is not an invocation'],
  ['sf org open --target-org DevSandboxOrg', true, 'org open allowlisted']
];

for (const [cmd, allowed, why] of cases) {
  test(`org-guard: ${why}`, () => {
    const r = evaluate(cmd, POLICY);
    assert.equal(r.allow, allowed, `${cmd}\n${r.reasons.join('\n')}`);
    if (!allowed) assert.ok(r.reasons.length > 0);
  });
}

test('org-guard with no allowlist still requires an explicit --target-org', () => {
  assert.equal(evaluate('sf project deploy start -d force-app', DEFAULTS).allow, false);
  assert.equal(evaluate('sf project deploy start -d force-app -o AnyOrg', DEFAULTS).allow, true);
});
