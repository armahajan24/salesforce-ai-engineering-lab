// Org contract tests: verify that the deployed configuration matches the security and
// integration assumptions in REQUIREMENTS.md. Read-only queries against the org.
// Skipped unless TF_ORG_TESTS=1 (CI sets it only when an org secret is configured).
//   TF_ORG_TESTS=1 node --test framework/integration/
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sfJson, TARGET_ORG } from '../lib/util.mjs';
import '../lib/org.mjs';

const enabled = process.env.TF_ORG_TESTS === '1';
const q = (soql, tooling = false) => {
  const j = sfJson(['data', 'query', '--query', soql, '--target-org', TARGET_ORG, ...(tooling ? ['--use-tooling-api'] : [])]);
  assert.equal(j.status, 0, j.message);
  return j.result.records;
};

test('TF_Order__c org-wide default is Private (sharing tests depend on it)', { skip: !enabled }, () => {
  const [e] = q("SELECT InternalSharingModel, ExternalSharingModel FROM EntityDefinition WHERE QualifiedApiName = 'TF_Order__c'");
  assert.equal(e.InternalSharingModel, 'Private');
});

test('TF_Order_User cannot read Internal_Margin__c but can read the other fields', { skip: !enabled }, () => {
  const rows = q("SELECT Field, PermissionsRead FROM FieldPermissions WHERE Parent.Name = 'TF_Order_User' AND SobjectType = 'TF_Order__c'");
  const readable = new Set(rows.filter((r) => r.PermissionsRead).map((r) => r.Field));
  assert.ok(!readable.has('TF_Order__c.Internal_Margin__c'), 'margin must not be readable');
  for (const f of ['Amount__c', 'Customer_Tier__c', 'Discount_Pct__c', 'Status__c']) assert.ok(readable.has(`TF_Order__c.${f}`), f);
});

test('TF_Order_Audit__c.Reason__c is required (the flow fault path relies on it)', { skip: !enabled }, () => {
  const [f] = q("SELECT IsNillable FROM FieldDefinition WHERE EntityDefinition.QualifiedApiName = 'TF_Order_Audit__c' AND QualifiedApiName = 'Reason__c'");
  assert.equal(f.IsNillable, false);
});

test('payment gateway named credential points at a non-routable synthetic host', { skip: !enabled }, () => {
  const [n] = q("SELECT DeveloperName, Endpoint FROM NamedCredential WHERE DeveloperName = 'TF_PaymentGateway'");
  assert.match(n.Endpoint, /\.invalid$/);
});

test('TF_Order_Escalation flow has an active version', { skip: !enabled }, () => {
  const [f] = q("SELECT ActiveVersionId, LatestVersionId FROM FlowDefinition WHERE DeveloperName = 'TF_Order_Escalation'", true);
  assert.ok(f.ActiveVersionId, 'active version');
});

test('TfOrderController is callable by TF_Order_User (class access)', { skip: !enabled }, () => {
  const rows = q("SELECT SetupEntityId FROM SetupEntityAccess WHERE Parent.Name = 'TF_Order_User' AND SetupEntityType = 'ApexClass'");
  const [cls] = q("SELECT Id FROM ApexClass WHERE Name = 'TfOrderController'");
  assert.ok(rows.some((r) => r.SetupEntityId === cls.Id));
});
