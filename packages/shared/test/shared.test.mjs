import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import sfCommand from '../../engineering-toolkit/plugins/sf-ai-toolkit/lib/sf-command.js';
import { loadLabConfig, LAB_ROOT } from '../src/config.mjs';
import { scanRepo, scanText } from '../src/privacy-scan.mjs';
import { sfJson, winQuote } from '../src/sf-cli.mjs';

const found = (cmd) => sfCommand.sfInvocations(cmd).map((i) => i.words.join(' '));

test('parser finds sf calls hidden in substitutions, wrappers and chains', () => {
  assert.deepEqual(found('echo $(sf project deploy start -o X)'), ['project deploy start']);
  assert.deepEqual(found('echo `sf org list`'), ['org list']);
  assert.deepEqual(found('bash -c "sf data query -o X"'), ['data query']);
  assert.deepEqual(found('cmd /c sf org list'), ['org list']);
  assert.deepEqual(found('git status && npx sf org list; sf data query'), ['org list', 'data query']);
  assert.deepEqual(found('npm test & sf org list'), ['org list']);
  assert.deepEqual(found('sf project \\\n deploy start'), ['project deploy start']);
});

test('parser does not split on separators inside quotes', () => {
  const [inv] = sfCommand.sfInvocations(`sf data query -q "SELECT Id FROM Case WHERE Subject = 'a;b|c'" -o X`);
  assert.equal(sfCommand.flagValue(inv.args, ['-o']), 'X');
  assert.ok(inv.args.includes("SELECT Id FROM Case WHERE Subject = 'a;b|c'"));
  assert.deepEqual(found('echo "run sf org list; later"'), []);
});

test('stderr redirects are not treated as background jobs', () => {
  assert.equal(sfCommand.sfInvocations('sf data query -q x -o X 2>&1')[0].args.at(-1), '2>&1');
});

test('sf runner refuses a missing or unlisted target org before spawning anything', () => {
  assert.throws(() => sfJson(['data', 'query', '--query', 'SELECT Id FROM Account']), /--target-org explicitly/);
  assert.throws(() => sfJson(['data', 'query', '--target-org', 'SomeOtherOrg']), /org policy/);
});

test('config falls back to the lab root from a temp folder', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sfai-'));
  assert.equal(path.dirname(loadLabConfig(dir).file), LAB_ROOT);
  fs.rmSync(dir, { recursive: true });
});

test('Windows quoting keeps cmd.exe metacharacters inside one argument', () => {
  assert.equal(winQuote('plain-arg'), 'plain-arg');
  assert.equal(winQuote('a & b'), '"a & b"');
  assert.equal(winQuote('say "hi"'), '"say ""hi"""');
});

test('privacy scan reports the kind, never the matched text', () => {
  const id = '00D' + 'Ab1Cd2Ef3Gh4';
  const hits = scanText('f.md', `org ${id}\nmail someone@` + 'corp-mail.net', [{ name: 'private term', re: /secretco/i }]);
  assert.deepEqual(hits.map((h) => h.kind), ['org id', 'e-mail']);
  assert.ok(!JSON.stringify(hits).includes(id));
  assert.equal(scanText('f.md', 'SecretCo', [{ name: 'private term', re: /secretco/i }]).length, 1);
  assert.deepEqual(scanText('f.md', 'a@example.com https://acme.my.salesforce.com acme--uat.sandbox.my.salesforce.com'), []);
  assert.deepEqual(scanText('f.md', 'hosts matching `*.develop.my.salesforce.com` or `.sandbox.my.salesforce.com`'), []);
  for (const real of ['mybakery', 'orgfarm-1a2b-dev-ed.develop', 'bakery--uat.sandbox']) {
    assert.equal(scanText('f.md', `https://${real}.my.` + 'salesforce.com')[0]?.kind, 'instance domain', real);
  }
});

test('history scan names the right file, also when a file was deleted', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'scan-'));
  const git = (...a) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', ...a], { cwd: root, stdio: 'pipe' });
  const address = ['someone', 'corp.test'].join('@');
  git('init', '-q');
  fs.writeFileSync(path.join(root, 'package-lock.json'), address);
  fs.writeFileSync(path.join(root, 'secret.txt'), address);
  fs.writeFileSync(path.join(root, 'a.txt'), 'one');
  git('add', '-A');
  git('commit', '-qm', 'add');
  fs.writeFileSync(path.join(root, 'a.txt'), 'two');
  fs.rmSync(path.join(root, 'package-lock.json'));
  fs.rmSync(path.join(root, 'secret.txt'));
  git('add', '-A');
  git('commit', '-qm', 'remove');
  const files = scanRepo(root, { history: true }).hits.map((h) => h.where.split(':')[1]);
  fs.rmSync(root, { recursive: true, force: true });
  assert.deepEqual(files, ['secret.txt', 'secret.txt']);
});
