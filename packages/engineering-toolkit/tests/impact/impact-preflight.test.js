'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { PLUGIN, FIXTURES } = require('../helpers');
const { analyzeImpact } = require(path.join(PLUGIN, 'lib', 'impact'));
const { preflight } = require(path.join(PLUGIN, 'lib', 'preflight'));

const PROJECT = path.join(FIXTURES, 'project');

test('impact of Account.TK_Tier__c finds Apex, Flow, LWC and permission set references', () => {
  const r = analyzeImpact(PROJECT, 'Account.TK_Tier__c');
  const files = new Set(r.references.map((x) => path.basename(x.file)));
  for (const f of ['TkTierService.cls', 'TkTierServiceTest.cls', 'TK_Tier_Update.flow-meta.xml', 'tkTierBadge.js', 'TK_Tier_Access.permissionset-meta.xml']) {
    assert.ok(files.has(f), `expected a reference in ${f}`);
  }
  assert.equal(r.risk, 'HIGH');
  assert.ok(r.byType.ApexClass && r.byType.Flow && r.byType.LightningComponentBundle && r.byType.PermissionSet);
});

test('impact does not attribute Contact.TK_Tier__c usage to Account.TK_Tier__c', () => {
  const r = analyzeImpact(PROJECT, 'Account.TK_Tier__c');
  assert.ok(!r.references.some((x) => x.file.endsWith('TkContactTier.cls')));
});

test('impact excludes the field definition itself and always reports blind spots', () => {
  const r = analyzeImpact(PROJECT, 'Account.TK_Tier__c');
  assert.ok(!r.references.some((x) => x.file.endsWith('TK_Tier__c.field-meta.xml')));
  assert.ok(r.blindSpots.length >= 3);
});

test('impact of an Apex class finds its test and callers', () => {
  const r = analyzeImpact(PROJECT, 'TkTierService');
  assert.deepEqual([...new Set(r.references.map((x) => path.basename(x.file)))], ['TkTierServiceTest.cls']);
});

test('impact of an unused component is LOW risk', () => {
  const r = analyzeImpact(PROJECT, 'TkNothingUsesThis');
  assert.equal(r.references.length, 0);
  assert.equal(r.risk, 'LOW');
});

test('preflight finds missing meta.xml, untested classes, old API, and computes RunSpecifiedTests', () => {
  const r = preflight(PROJECT);
  const rules = r.findings.map((f) => `${f.rule}:${f.file || f.element}`);
  assert.ok(rules.some((x) => x.startsWith('missing-meta-xml') && x.includes('TkNoMeta.cls')));
  assert.ok(rules.includes('no-test-class:TkNoMeta'));
  assert.ok(rules.includes('no-test-class:TkContactTier'));
  assert.ok(!rules.includes('no-test-class:TkTierService'));
  assert.ok(rules.some((x) => x.startsWith('old-api-version') && x.includes('TkContactTier')));
  assert.deepEqual(r.specifiedTests, ['TkTierServiceTest']);
  assert.match(r.command, /--test-level RunSpecifiedTests --tests TkTierServiceTest --target-org <alias>/);
});

test('preflight on a non-SFDX folder is CRITICAL', () => {
  const r = preflight(path.join(FIXTURES, 'apex'));
  assert.equal(r.findings[0].rule, 'no-sfdx-project');
});

test('preflight accepts a class that is tested through its caller, and says so', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'preflight-'));
  const dir = path.join(root, 'force-app');
  fs.mkdirSync(dir);
  fs.writeFileSync(path.join(root, 'sfdx-project.json'), '{"packageDirectories":[{"path":"force-app"}],"sourceApiVersion":"67.0"}');
  const cls = (name, body) => {
    fs.writeFileSync(path.join(dir, `${name}.cls`), body);
    fs.writeFileSync(path.join(dir, `${name}.cls-meta.xml`), '<ApexClass><apiVersion>67.0</apiVersion></ApexClass>');
  };
  cls('TkAction', 'public with sharing class TkAction { void run() { TkService.go(); } }');
  cls('TkService', 'public with sharing class TkService { static void go() {} }');
  cls('TkOrphan', 'public with sharing class TkOrphan {} // mentions nothing');
  cls('TkActionTest', '@IsTest private class TkActionTest { @IsTest static void t() { new TkAction(); } }');
  const rules = preflight(root).findings.map((f) => `${f.rule}:${f.element}`);
  fs.rmSync(root, { recursive: true });
  assert.deepEqual(rules.sort(), ['indirect-test-only:TkService', 'no-test-class:TkOrphan']);
});
