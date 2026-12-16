import test from 'node:test';
import assert from 'node:assert/strict';
import { isAuthFailure } from '../lib/auth.mjs';

test('"Not logged in" JSON result is an auth failure, not a model result', () => {
  const parsed = { type: 'result', is_error: true, result: 'Not logged in · Please run /login', total_cost_usd: 0 };
  assert.equal(isAuthFailure({ stdout: JSON.stringify(parsed), stderr: '' }, parsed), true);
});

test('plain-text auth error on stderr is detected', () => {
  assert.equal(isAuthFailure({ stdout: '', stderr: 'Invalid API key · Please run /login' }, null), true);
});

test('a normal result that mentions login code is not flagged', () => {
  const parsed = { type: 'result', is_error: false, result: 'Wrote TfOrderServiceTest.cls covering the login-free path.' };
  assert.equal(isAuthFailure({ stdout: JSON.stringify(parsed), stderr: '' }, parsed), false);
});
