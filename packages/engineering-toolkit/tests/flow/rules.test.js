'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { buildFlowModel } = require('../../plugins/sf-ai-toolkit/lib/flow/flow-model');
const { analyze, score } = require('../../plugins/sf-ai-toolkit/lib/flow/rules');
const { DEFAULTS } = require('../../plugins/sf-ai-toolkit/lib/flow/config');

function analyzeFixture(name, config = DEFAULTS) {
  const xml = fs.readFileSync(path.join(__dirname, '..', 'fixtures', 'flow', name), 'utf8');
  const model = buildFlowModel(xml);
  return analyze(model, config);
}

function has(findings, rule) {
  return findings.some((f) => f.rule === rule);
}

test('detects DML inside loop', () => {
  const findings = analyzeFixture('dml-inside-loop.flow-meta.xml');
  assert.ok(has(findings, 'dml-inside-loop'));
  const f = findings.find((x) => x.rule === 'dml-inside-loop');
  assert.equal(f.severity, 'HIGH');
  assert.equal(f.element, 'Update_Contact');
});

test('detects Get Records inside loop', () => {
  const findings = analyzeFixture('get-inside-loop.flow-meta.xml');
  assert.ok(has(findings, 'get-inside-loop'));
  const f = findings.find((x) => x.rule === 'get-inside-loop');
  assert.equal(f.element, 'Get_Task');
});

test('does not flag the bulk-safe collection-update pattern', () => {
  const findings = analyzeFixture('good-flow.flow-meta.xml');
  assert.ok(!has(findings, 'dml-inside-loop'));
  assert.ok(!has(findings, 'get-inside-loop'));
  assert.ok(!has(findings, 'missing-fault-connector'));
  assert.ok(!has(findings, 'unused-resource'));
  assert.ok(!has(findings, 'recursion-risk'));
});

test('detects missing fault connectors', () => {
  const findings = analyzeFixture('missing-fault.flow-meta.xml');
  assert.ok(has(findings, 'missing-fault-connector'));
});

test('a before-save update of $Record needs no fault connector, an after-save DML does', () => {
  const flow = (trigger, target) => `<Flow xmlns="http://soap.sforce.com/2006/04/metadata">
    <recordUpdates><name>Set_Due</name><label>Set Due</label>${target}</recordUpdates>
    <start><connector><targetReference>Set_Due</targetReference></connector><object>Case</object><triggerType>${trigger}</triggerType></start>
  </Flow>`;
  const flagged = (xml) => has(analyze(buildFlowModel(xml), DEFAULTS), 'missing-fault-connector');
  assert.equal(flagged(flow('RecordBeforeSave', '<inputReference>$Record</inputReference>')), false);
  assert.equal(flagged(flow('RecordAfterSave', '<inputReference>$Record</inputReference>')), true);
  assert.equal(flagged(flow('RecordAfterSave', '<object>Account</object>')), true);
});

test('missing fault connector is suppressed when require_fault_paths is off', () => {
  const findings = analyzeFixture('missing-fault.flow-meta.xml', { ...DEFAULTS, require_fault_paths: 'off' });
  assert.ok(!has(findings, 'missing-fault-connector'));
});

test('detects unused resources', () => {
  const findings = analyzeFixture('unused-variable.flow-meta.xml');
  const f = findings.find((x) => x.rule === 'unused-resource');
  assert.ok(f);
  assert.equal(f.element, 'tmpAccount');
});

test('detects recursion risk on an unguarded self-updating after-save flow', () => {
  const findings = analyzeFixture('recursion-risk.flow-meta.xml');
  assert.ok(has(findings, 'recursion-risk'));
});

test('does not flag recursion risk when a $Record__Prior guard is present', () => {
  const xml = fs
    .readFileSync(path.join(__dirname, '..', 'fixtures', 'flow', 'recursion-risk.flow-meta.xml'), 'utf8')
    // Normalise CRLF -> LF: on Windows (core.autocrlf=true) the fixture is checked out with
    // CRLF, so the '\n'-based replace below silently matched nothing (bug found while porting).
    .replace(/\r\n/g, '\n')
    .replace(
      '<field>StageName</field>\n            <operator>EqualTo</operator>\n            <value>\n                <stringValue>Closed Won</stringValue>\n            </value>',
      '<field>StageName</field>\n            <operator>EqualTo</operator>\n            <value>\n                <elementReference>$Record__Prior.StageName</elementReference>\n            </value>'
    );
  const model = buildFlowModel(xml);
  const findings = analyze(model, DEFAULTS);
  assert.ok(!has(findings, 'recursion-risk'));
});

test('score deducts more for higher-severity findings', () => {
  const goodFindings = analyzeFixture('good-flow.flow-meta.xml');
  const badFindings = analyzeFixture('dml-inside-loop.flow-meta.xml');
  assert.ok(score(goodFindings) > score(badFindings));
});

test('flags oversized flows against a lowered max_elements', () => {
  const findings = analyzeFixture('good-flow.flow-meta.xml', { ...DEFAULTS, max_elements: 1 });
  assert.ok(has(findings, 'large-monolithic-flow'));
});
