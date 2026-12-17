import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validateManifest, materialize, manifest } from '../lib/variants.mjs';
import { lintFlow } from '../flow-lint/flow-lint.mjs';

const FLOW = 'force-app/main/default/flows/TF_Order_Escalation.flow-meta.xml';

test('manifest snippets are unique and every variant builds', () => {
  assert.deepEqual(validateManifest(), []);
});

test('each single-fault variant differs from FIXED in exactly the defect file', () => {
  const fixed = materialize('fixed');
  for (const d of manifest.defects) {
    const v = materialize(`fixed+${d.id}`);
    const diff = [...v].filter(([rel, c]) => fixed.get(rel) !== c).map(([rel]) => rel);
    assert.deepEqual(diff, [d.file], d.id);
  }
});

test('flow lint: FL001 on Create_Audit only when the fault connector is missing', () => {
  const shipped = lintFlow(materialize('shipped').get(FLOW)).filter((f) => f.rule === 'FL001').map((f) => f.element);
  const fixed = lintFlow(materialize('fixed').get(FLOW)).filter((f) => f.rule === 'FL001').map((f) => f.element);
  assert.ok(shipped.includes('Create_Audit'));
  assert.ok(!fixed.includes('Create_Audit'));
  assert.ok(!fixed.includes('Log_Error'), 'fault handler itself is exempt');
});

test('fileBase gives the same answer for Windows and POSIX paths (CI re-score runs on Linux)', async () => {
  const { fileBase } = await import('../lib/util.mjs');
  assert.equal(fileBase('apps\\order-pricing\\force-app\\main\\default\\classes\\TfOrderService.cls'), 'TfOrderService.cls');
  assert.equal(fileBase('apps/order-pricing/force-app/main/default/flows/TF_Order_Escalation.flow-meta.xml'), 'TF_Order_Escalation.flow-meta.xml');
  assert.equal(fileBase(undefined), '');
});
