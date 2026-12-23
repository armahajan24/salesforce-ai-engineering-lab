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
  ['sf org open --target-org DevSandboxOrg', true, 'org open allowlisted'],
  // Found in a security review: each of these used to pass.
  ['timeout 60 sf data query -q x -o ClientProd', false, 'unknown wrapper with arguments'],
  ['for i in 1 2; do sf data query -q x -o ClientProd; done', false, 'inside a loop'],
  ['if true; then sf data query -q x -o ClientProd; fi', false, 'inside a condition'],
  ['eval "sf data query -q x -o ClientProd"', false, 'eval'],
  ['echo x | xargs sf data query -o ClientProd -q', false, 'xargs'],
  ['env -u A npx -y sf data query -q x -o ClientProd', false, 'runner options'],
  ['& "C:\\Program Files\\sf\\bin\\sf.cmd" data query -q x -o ClientProd', false, 'PowerShell call operator with a path'],
  ['sf data query -q x --target-org DevSandboxOrg --target-org ClientProd', false, 'the CLI uses the last target'],
  ['sf data query -q x -o DevSandboxOrg -oClientProd', false, 'attached short flag'],
  ['sf query data -q x', false, 'words in another order'],
  ['sf set config target-org=ClientProd', false, 'default org change in another order'],
  ['sf org list limits', false, 'org command that looks local'],
  ['sf update record data -s Account', false, 'verb that is also a local command'],
  ['sf logic run test --tests TkTest', false, 'unknown command needs a target'],
  ['sf alias set DevSandboxOrg=ClientProd', false, 'repointing an allowlisted alias'],
  ['sf org login web --alias DevSandboxOrg', false, 'login that reuses an allowlisted alias'],
  ['sf org login web --alias Another --set-default', false, 'login that changes the default org'],
  ['bash -c "bash -c \'sf data query -q x -o ClientProd\'"', false, 'nested shells'],
  ['npm exec sf data query -- -q x -o ClientProd', false, 'npm exec'],
  // ... and these must keep working.
  ['timeout 60 sf data query -q x -o DevSandboxOrg', true, 'wrapper with an allowlisted org'],
  ['sf data create record -s Account -v "Name=Acme" -o DevSandboxOrg', true, '-v is --values here, not a dev hub'],
  ['sf data query --help', true, 'help is local'],
  ['git commit -m "sf" && ls sf # sf data query', true, 'mentions and comments'],
  ['sf project generate manifest --source-dir force-app', true, 'manifest from source is local'],
  ['sf project generate manifest --from-org ClientProd', false, 'manifest from an org is not'],
  ['which sf; sf --version; sf plugins; sf config get target-org', true, 'local commands']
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
