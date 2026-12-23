import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildInventory, counts, parseApexClass } from '../src/lib/inventory.mjs';
import { buildDependencyGraph, dependentsOf, automationOn } from '../src/lib/dependencies.mjs';

const APEX = 'fixtures/apex-heavy-org';
const FLOW = 'fixtures/flow-heavy-org';
const apex = buildInventory(APEX);
const flow = buildInventory(FLOW);

test('apex fixture inventory', () => {
  const c = counts(apex);
  assert.equal(c.apexClasses, 14);
  assert.equal(c.apexTriggers, 2);
  assert.equal(c.flows, 1);
  assert.equal(apex.apexTriggers.CaseTrigger.object, 'Case');
  assert.equal(apex.apexClasses.CaseTriggerHandler.extends, 'TriggerHandler');
  assert.deepEqual(apex.apexClasses.OutboundNotificationQueueable.implements, ['Queueable', 'Database.AllowsCallouts']);
  assert.deepEqual(apex.apexClasses.OpsNotificationService.callouts, ['Ops_Webhook']);
  assert.equal(apex.apexClasses.TestDataFactory.isTest, true);
  assert.equal(apex.apexClasses.IntegrationLogger.sharing, 'without');
  assert.ok(apex.apexClasses.CaseService.methods.includes('applySlaDates'));
  assert.equal(apex.objects.SLA_Policy__mdt.kind, 'customMetadata');
  assert.equal(apex.objects.Case.fields.Escalated__c.type, 'Checkbox');
  assert.deepEqual(apex.objects.Account.fields.Tier__c.values, ['Platinum', 'Gold', 'Standard']);
  assert.equal(apex.permissionSets.Support_Agent.fields['Case.Escalated__c'].edit, true);
  assert.ok(apex.customMetadataRecords.includes('SLA_Policy.Platinum_High'));
  assert.ok(apex.objects.Case.validationRules.Escalation_Reason_Required.active);
});

test('flow fixture inventory', () => {
  assert.equal(counts(flow).apexTriggers, 0);
  const f = flow.flows.Case_After_Save_Escalation_Actions;
  assert.equal(f.triggerType, 'RecordAfterSave');
  assert.equal(f.object, 'Case');
  assert.deepEqual(f.subflows, ['Sub_Create_Followup_Task']);
  assert.ok(f.fields.includes('Account.CSM__c'), 'follows $Record.Account.CSM__c');
  assert.equal(flow.flows.Case_Scheduled_Response_Check.triggerType, 'Scheduled');
  assert.deepEqual(flow.flows.Ops_Alert_Event_Handler.apexActions, ['OpsAlertCalloutAction']);
  assert.equal(flow.objects.Support_Settings__c.kind, 'customSetting');
  assert.equal(flow.objects.Ops_Alert__e.kind, 'platformEvent');
  assert.ok(flow.flows.Case_Before_Save_Set_Response_Due.fields.includes('Support_Settings__c.Platinum_Response_Hours__c'));
});

test('inventory is deterministic', () => {
  assert.equal(JSON.stringify(buildInventory(APEX)), JSON.stringify(apex));
});

test('method parser ignores comments, strings and control keywords', () => {
  const p = parseApexClass('X', `public class X {\n // public void fake()\n String s = 'public void alsoFake()';\n public static Map<Id, Account> real(Set<Id> ids) { if (true) {} return null; }\n static void testLike() {}\n}`);
  assert.deepEqual(p.methods, ['real', 'testLike']);
});

test('static dependency graph', () => {
  const g = buildDependencyGraph(apex, APEX);
  const has = (from, to) => g.edges.some((e) => e.from === from && e.to === to);
  assert.ok(has('ApexTrigger:CaseTrigger', 'CustomObject:Case'));
  assert.ok(has('ApexTrigger:CaseTrigger', 'ApexClass:CaseTriggerHandler'));
  assert.ok(has('ApexClass:CaseService', 'ApexClass:SlaPolicyService'));
  assert.ok(has('ApexClass:OpsNotificationService', 'NamedCredential:Ops_Webhook'));
  assert.ok(has('ValidationRule:Case.Escalation_Reason_Required', 'CustomField:Case.Escalated__c'));
  assert.ok(has('PermissionSet:Support_Agent', 'CustomField:Case.Escalated__c'));
  const deps = dependentsOf(g, 'ApexClass:CaseService', 1).map((d) => d.node);
  assert.ok(deps.includes('ApexClass:CaseTriggerHandler'));
  assert.ok(deps.includes('ApexClass:CaseServiceTest') === false, 'test calls via trigger, not directly');
});

test('automation per object', () => {
  const a = automationOn(flow, 'Case');
  assert.equal(a.triggers.length, 0);
  assert.equal(a.flows.length, 4);
  assert.equal(automationOn(apex, 'Case').triggers[0].name, 'CaseTrigger');
});
