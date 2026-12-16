'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { parseMinimalYaml, DEFAULTS } = require('../../plugins/sf-ai-toolkit/lib/flow/config');

test('parses nested flow_rules mapping', () => {
  const parsed = parseMinimalYaml(`
flow_rules:
  max_elements: 40
  naming:
    variables: camelCase
    flows: PascalCase
  require_descriptions: true
  require_fault_paths: recommended
`);
  assert.equal(parsed.flow_rules.max_elements, 40);
  assert.equal(parsed.flow_rules.naming.variables, 'camelCase');
  assert.equal(parsed.flow_rules.require_descriptions, true);
  assert.equal(parsed.flow_rules.require_fault_paths, 'recommended');
});

test('ignores comments and blank lines', () => {
  const parsed = parseMinimalYaml(`
# a comment
flow_rules:
  max_elements: 10 # inline comment

`);
  assert.equal(parsed.flow_rules.max_elements, 10);
});

test('defaults are internally consistent', () => {
  assert.equal(typeof DEFAULTS.max_elements, 'number');
  assert.equal(typeof DEFAULTS.naming, 'object');
});
