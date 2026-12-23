import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { analyzeApex, analyzeJest, stripComments } from '../scorer/assertions.mjs';

test('reference Apex suite: every assertion carries a message, none trivial', () => {
  const r = analyzeApex(fs.readFileSync('reference-tests/force-app/main/default/classes/TfRefOrderPricingTest.cls', 'utf8'));
  assert.equal(r.testMethods, 15);
  assert.equal(r.trivialAssertions, 0);
  assert.equal(r.methodsWithoutAssertions, 0);
  assert.equal(r.assertions, r.assertionsWithMessage);
  assert.equal(r.signals.runAs, true);
  assert.equal(r.signals.flsCheck, true);
  assert.equal(r.signals.injectionPayload, true);
});

test('flags weak Apex assertions', () => {
  const src = `@IsTest private class T {
    @IsTest static void a() { System.assert(true); }
    @IsTest static void b() { Integer x = 1; System.assertEquals(x, x); Assert.areEqual(1, x); }
    @IsTest static void c() { try { doIt(); } catch (Exception e) { } }
    // @IsTest static void commented() { System.assert(false, 'x'); }
  }`;
  const r = analyzeApex(src);
  assert.equal(r.testMethods, 3);
  assert.equal(r.trivialAssertions, 2);
  assert.equal(r.assertionsWithMessage, 0);
  assert.equal(r.methodsWithoutAssertions, 1);
  assert.equal(r.swallowingCatches, 1);
});

test('Jest heuristics', () => {
  const src = `describe('x', () => {
    it('trivial', () => { expect(true).toBe(true); });
    it('none', async () => { await flush(); });
    it('real', () => { getOrders.emit([]); expect(el.options[0].label).toBe('All'); });
  });`;
  const r = analyzeJest(src);
  assert.equal(r.tests, 3);
  assert.equal(r.testsWithoutExpect, 1);
  assert.equal(r.trivialExpects, 1);
  assert.equal(r.signals.emptyEmit, true);
  assert.equal(r.signals.optionsShape, true);
});

test('stripComments keeps strings with comment markers', () => {
  assert.equal(stripComments("String s = 'a // b'; // gone").includes("'a // b'"), true);
  assert.equal(stripComments("x // gone").includes('gone'), false);
});
