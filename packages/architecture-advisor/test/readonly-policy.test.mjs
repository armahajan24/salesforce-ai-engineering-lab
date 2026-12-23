import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checkSfArgs, checkShellCommand, tokenize } from '../src/lib/readonly-policy.mjs';

const ORGS = ['ApprovedOrg'];
const ok = (cmd) => assert.equal(checkShellCommand(cmd, ORGS).allowed, true, cmd);
const no = (cmd) => assert.equal(checkShellCommand(cmd, ORGS).allowed, false, cmd);

test('allows read-only commands against the approved org', () => {
  ok('sf org list metadata --metadata-type ApexClass --target-org ApprovedOrg');
  ok('sf project retrieve start --manifest manifest/org-discovery.xml --target-org ApprovedOrg');
  ok('sf sobject describe --sobject Account -o ApprovedOrg --json');
  ok('sf data query --use-tooling-api --query "SELECT Id FROM MetadataComponentDependency" --target-org ApprovedOrg');
  ok('sf --version');
  ok('git status && npm test');
});

test('blocks write commands even against the approved org', () => {
  no('sf project deploy start --source-dir force-app --target-org ApprovedOrg');
  no('sf data create record --sobject Account --values "Name=x" --target-org ApprovedOrg');
  no('sf data delete bulk --sobject Account --file x.csv --target-org ApprovedOrg');
  no('sf apex run --file x.apex --target-org ApprovedOrg');
  no('sf org create scratch --definition-file x.json --target-dev-hub ApprovedOrg');
  no('sf config set target-org=ApprovedOrg');
  no('sfdx force:source:deploy -u ApprovedOrg');
});

test('blocks other orgs and the implicit default org', () => {
  no('sf org list metadata --metadata-type ApexClass --target-org SomeoneElsesOrg');
  no('sf org list metadata --metadata-type ApexClass');
  no('sf org list');
  no('sf org display --target-org ApprovedOrg');
});

test('data query must be a SELECT and not read from a file', () => {
  assert.equal(checkSfArgs(['data', 'query', '--query', 'DELETE FROM Account', '--target-org', 'ApprovedOrg'], ORGS).allowed, false);
  assert.equal(checkSfArgs(['data', 'query', '--file', 'q.soql', '--query', 'SELECT Id FROM Account', '--target-org', 'ApprovedOrg'], ORGS).allowed, false);
});

test('checks every sf segment in a compound command', () => {
  no('sf org list metadata --metadata-type Flow --target-org ApprovedOrg && sf project deploy start --target-org ApprovedOrg');
  no('echo hi; sf data update record --target-org ApprovedOrg');
  no('FOO=1 npx sf project deploy start --target-org ApprovedOrg');
  no('C:/tools/sf.cmd project deploy start --target-org ApprovedOrg');
});

test('no approved orgs means no org access', () => {
  assert.equal(checkShellCommand('sf org list metadata --metadata-type Flow --target-org ApprovedOrg', []).allowed, false);
});

test('tokenizer keeps quoted SOQL together', () => {
  assert.deepEqual(tokenize(`sf data query --query "SELECT Id FROM Case WHERE Status = 'New'"`), ['sf', 'data', 'query', '--query', "SELECT Id FROM Case WHERE Status = 'New'"]);
});
