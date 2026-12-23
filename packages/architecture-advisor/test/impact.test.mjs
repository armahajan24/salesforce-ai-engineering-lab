import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { analyzeChange, componentOf } from '../src/lib/impact.mjs';

const FIXTURE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'fixtures', 'apex-heavy-org');
const run = (...t) => analyzeChange(FIXTURE, path.join(FIXTURE, 'force-app'), t);

test('combines graph and text evidence for a field', () => {
  const [r] = run('Case.SLA_Due_At__c');
  assert.equal(r.exists, true);
  const names = r.components.map((c) => c.component);
  assert.ok(names.includes('ApexClass:CaseService'), names.join());
  assert.ok(r.foundByBoth > 0);
  assert.ok(r.components.every((c) => c.evidence.length));
});

test('reports an unknown component as not found instead of inventing dependents', () => {
  const [r] = run('Case.Does_Not_Exist__c');
  assert.equal(r.exists, false);
  assert.deepEqual(r.components, []);
});

test('maps source paths to component names', () => {
  assert.equal(componentOf({ file: 'force-app/main/default/lwc/srmConsole/srmConsole.js', type: 'LWC' }), 'LightningComponentBundle:srmConsole');
  assert.equal(componentOf({ file: 'force-app/main/default/objects/Case/fields/X__c.field-meta.xml', type: 'Field' }), 'CustomField:Case.X__c');
  assert.equal(componentOf({ file: 'force-app/main/default/classes/A.cls', type: 'Apex' }), 'ApexClass:A');
});
