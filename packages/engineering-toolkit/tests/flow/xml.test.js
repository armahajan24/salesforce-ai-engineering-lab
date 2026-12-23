'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { parseXML, childText, childrenNamed } = require('../../plugins/sf-ai-toolkit/lib/flow/xml');

test('parses a simple element with attributes and text', () => {
  const root = parseXML('<Flow xmlns="urn:x"><label>Hello &amp; World</label></Flow>');
  assert.equal(root.name, 'Flow');
  assert.equal(root.attrs.xmlns, 'urn:x');
  assert.equal(childText(root, 'label'), 'Hello & World');
});

test('handles repeated sibling elements', () => {
  const root = parseXML('<Flow><filters><a/></filters><filters><b/></filters></Flow>');
  assert.equal(childrenNamed(root, 'filters').length, 2);
});

test('skips XML declaration and comments', () => {
  const root = parseXML('<?xml version="1.0"?><!-- top comment --><Flow><!-- inner --><a>1</a></Flow>');
  assert.equal(root.name, 'Flow');
  assert.equal(childText(root, 'a'), '1');
});

test('handles self-closing elements', () => {
  const root = parseXML('<Flow><empty/></Flow>');
  const empty = childrenNamed(root, 'empty')[0];
  assert.deepEqual(empty.children, []);
  assert.equal(empty.text, '');
});

test('throws a descriptive error on malformed input', () => {
  assert.throws(() => parseXML('<Flow><a></b></Flow>'), /mismatched closing tag/);
});
