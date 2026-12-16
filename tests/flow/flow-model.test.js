'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { buildFlowModel, loopBody } = require('../../plugins/sf-ai-toolkit/lib/flow/flow-model');

function loadFixture(name) {
  return fs.readFileSync(path.join(__dirname, '..', 'fixtures', 'flow', name), 'utf8');
}

test('builds start metadata from a record-triggered flow', () => {
  const model = buildFlowModel(loadFixture('good-flow.flow-meta.xml'));
  assert.equal(model.start.object, 'Case');
  assert.equal(model.start.triggerType, 'RecordAfterSave');
  assert.equal(model.start.recordTriggerType, 'Update');
  assert.equal(model.start.filters.length, 1);
  assert.equal(model.start.filters[0].field, 'Status');
});

test('loopBody finds elements reachable from nextValueConnector, excluding fault edges', () => {
  const model = buildFlowModel(loadFixture('good-flow.flow-meta.xml'));
  const body = loopBody(model, 'Loop_Contacts');
  assert.ok(body.has('Assign_Update_To_Collection'));
  assert.ok(!body.has('Update_Contacts'), 'element after the loop exit should not be in the body');
});

test('loopBody detects a DML element placed directly in the loop body', () => {
  const model = buildFlowModel(loadFixture('dml-inside-loop.flow-meta.xml'));
  const body = loopBody(model, 'Loop_Contacts');
  assert.ok(body.has('Update_Contact'));
});

test('collects declared resources', () => {
  const model = buildFlowModel(loadFixture('unused-variable.flow-meta.xml'));
  assert.ok(model.resources.has('varUsed'));
  assert.ok(model.resources.has('tmpAccount'));
});
