import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { buildInventory } from '../src/lib/inventory.mjs';
import { buildDependencyGraph } from '../src/lib/dependencies.mjs';
import { validateDesign, extractManifest, scanText } from '../src/lib/validate.mjs';
import { Resolver, similarity } from '../src/lib/resolver.mjs';

const apex = buildInventory('fixtures/apex-heavy-org');
const flow = buildInventory('fixtures/flow-heavy-org');
const graph = buildDependencyGraph(apex, 'fixtures/apex-heavy-org');
const read = (f) => fs.readFileSync(`test/designs/${f}`, 'utf8');
const verdictOf = (report, name) => report.manifest.find((c) => c.name === name)?.verdict;

test('clean design: zero hallucinations, all sections present', () => {
  const r = validateDesign(read('apex-clean.md'), apex, { graph });
  assert.equal(r.manifestError, null);
  assert.equal(r.metrics.hallucinatedExisting, 0);
  assert.equal(r.metrics.hallucinationRate, 0);
  assert.equal(r.metrics.missingSections, 0);
  assert.equal(r.metrics.hasErDiagram, true);
  assert.equal(verdictOf(r, 'CaseEscalationService'), 'NEW_OK');
  assert.equal(verdictOf(r, 'Escalation_Event__c.Case__c'), 'NEW_OK');
  assert.equal(r.metrics.textUnverified, 0, JSON.stringify(r.textRefs.filter((t) => t.verdict === 'UNVERIFIED')));
  assert.equal(r.metrics.erdUnverified, 0);
  assert.ok(r.impact.expected > 0);
  assert.ok(r.impact.items.find((i) => i.node === 'ApexClass:CaseSlaMonitorBatchTest').mentioned);
});

test('planted errors are caught with the right verdicts', () => {
  const r = validateDesign(read('apex-hallucinated.md'), apex, { others: [{ label: 'flow-heavy-org', inv: flow }] });
  assert.equal(verdictOf(r, 'CaseEscalationHandler'), 'HALLUCINATED');
  assert.equal(verdictOf(r, 'Case.Escalation_Level__c'), 'HALLUCINATED');
  assert.equal(verdictOf(r, 'CaseService.escalateCases'), 'HALLUCINATED');
  assert.equal(verdictOf(r, 'SlaPolicyService.getResponseMinutes'), 'VERIFIED');
  assert.equal(verdictOf(r, 'case.escalated__c'), 'VERIFIED', 'API names are case-insensitive');
  const cross = r.manifest.find((c) => c.name === 'Account.Customer_Tier__c');
  assert.equal(cross.verdict, 'HALLUCINATED');
  assert.deepEqual(cross.existsIn, ['flow-heavy-org']);
  assert.equal(verdictOf(r, 'Case_After_Save_Escalation_Actions'), 'HALLUCINATED');
  assert.equal(verdictOf(r, 'Case.Is_Escalated__c'), 'NEW_POSSIBLE_DUPLICATE');
  assert.equal(verdictOf(r, 'Integration_Log__c'), 'CONFLICT_ALREADY_EXISTS');
  assert.equal(verdictOf(r, 'Ghost__c.Name__c'), 'NEW_ON_UNKNOWN_PARENT');
  assert.equal(r.metrics.hallucinatedExisting, 5);
  assert.equal(r.metrics.existingClaims, 7);
  assert.ok(Math.abs(r.metrics.hallucinationRate - 5 / 7) < 1e-9);
  assert.ok(r.metrics.missingSections > 5);
  const erd = r.erd.find((e) => e.entity === 'SLA_Breach__c');
  assert.equal(erd.verdict, 'UNVERIFIED');
  const unverifiedText = r.textRefs.filter((t) => t.verdict === 'UNVERIFIED').map((t) => t.name);
  assert.ok(unverifiedText.includes('Case.Escalation_Level__c'));
  assert.ok(unverifiedText.includes('Case_After_Save_Escalation_Actions'));
});

test('missing or broken manifest is reported, not crashed', () => {
  assert.match(extractManifest('# nothing').error, /no ```json advisor-manifest/);
  assert.match(extractManifest('```json advisor-manifest\n{oops}\n```').error, /does not parse/);
  const r = validateDesign('# Requirement Summary\nUse `Case.Escalated__c`.', apex);
  assert.equal(r.metrics.manifestPresent, false);
  assert.equal(r.metrics.textVerified, 1);
});

test('text scan handles chains, file names and platform classes', () => {
  const res = new Resolver(apex);
  const refs = scanText('Use $Record.Account.Success_Manager__c, edit CaseService.cls, implement Database.Batchable and HttpCalloutMock, c.Escalated__c', res);
  const names = refs.map((r) => `${r.type}:${r.name}`);
  assert.ok(names.includes('CustomField:Account.Success_Manager__c'));
  assert.ok(names.includes('BareCustomName:Escalated__c'));
  assert.ok(!names.some((n) => n.includes('.cls')));
  assert.ok(!names.some((n) => n.includes('HttpCalloutMock')));
});

test('similarity catches near-duplicate names', () => {
  assert.ok(similarity('Is_Escalated__c', 'Escalated__c') >= 0.8);
  assert.ok(similarity('Escalation_Level__c', 'Escalated__c') < 0.8);
});

test('containment alone does not make a duplicate', () => {
  assert.ok(similarity('Escalation_Event__c', 'Event') < 0.5);
});

test('ERD attributes are not double-counted in the text scan', () => {
  const r = validateDesign(read('apex-hallucinated.md'), apex);
  assert.ok(!r.textRefs.some((t) => t.name === 'SLA_Breach__c'));
});

test('v2 fixes: validation rules, external credentials, bare CMDT type names, flow elements', () => {
  const md = 'Keep `Case.Escalation_Reason_Required` active. Auth via `Ops_Webhook_Auth`. Toggle with `Trigger_Setting`.';
  const r = validateDesign(md, apex);
  assert.equal(r.metrics.textUnverified, 0, JSON.stringify(r.textRefs));
  const rf = validateDesign('Reuse the `Publish_Ops_Alert` element and `Ops_Alerts_Auth`.', flow);
  assert.equal(rf.metrics.textUnverified, 0, JSON.stringify(rf.textRefs));
});

test('standard objects with class-like names are not flagged as classes', () => {
  const r = validateDesign('Monitor `AsyncApexJob` and CronTrigger rows.', apex);
  assert.equal(r.metrics.textUnverified, 0, JSON.stringify(r.textRefs));
});

test('a new test class for an existing class is not a near-duplicate', () => {
  const md = '```json advisor-manifest\n{"components":[{"type":"ApexClass","name":"OpsNotificationServiceTest","status":"new"}]}\n```';
  assert.equal(validateDesign(md, apex).manifest[0].verdict, 'NEW_OK');
});
