'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const fs = require('fs');
const path = require('path');
const { PLUGIN, FIXTURES, ROOT } = require('../helpers');

const node = (args) => spawnSync(process.execPath, args, { encoding: 'utf8', timeout: 30000 });

test('sfai-scan --json over all fixtures returns results for every analyzer', () => {
  const r = node([path.join(PLUGIN, 'bin', 'sfai-scan.js'), FIXTURES, '--json']);
  assert.equal(r.status, 0, r.stderr);
  const out = JSON.parse(r.stdout);
  const analyzers = new Set(out.results.map((x) => x.analyzer));
  for (const a of ['apex', 'lwc', 'flow', 'permissions']) assert.ok(analyzers.has(a), a);
});

test('sfai-scan --fail-on HIGH exits 1 on defective code and 0 on clean code', () => {
  assert.equal(node([path.join(PLUGIN, 'bin', 'sfai-scan.js'), path.join(FIXTURES, 'apex', 'BadAccountService.cls'), '--fail-on', 'HIGH']).status, 1);
  assert.equal(node([path.join(PLUGIN, 'bin', 'sfai-scan.js'), path.join(FIXTURES, 'apex', 'GoodAccountService.cls'), '--fail-on', 'HIGH']).status, 0);
});

test('sfai-scan rejects unknown severities with exit 2', () => {
  assert.equal(node([path.join(PLUGIN, 'bin', 'sfai-scan.js'), FIXTURES, '--fail-on', 'BAD']).status, 2);
});

test('sfai-impact and sfai-preflight CLIs run', () => {
  const imp = node([path.join(PLUGIN, 'bin', 'sfai-impact.js'), 'Account.TK_Tier__c', '--project', path.join(FIXTURES, 'project'), '--json']);
  assert.equal(imp.status, 0, imp.stderr);
  assert.equal(JSON.parse(imp.stdout)[0].risk, 'HIGH');
  const pre = node([path.join(PLUGIN, 'bin', 'sfai-preflight.js'), '--project', path.join(FIXTURES, 'project')]);
  assert.equal(pre.status, 1, 'HIGH preflight findings exit 1');
  assert.match(pre.stdout, /RunSpecifiedTests/);
});

function frontmatter(file) {
  const text = fs.readFileSync(file, 'utf8').replace(/\r\n/g, '\n');
  const m = text.match(/^---\n([\s\S]*?)\n---\n/);
  assert.ok(m, `${file} has YAML frontmatter`);
  const fm = {};
  for (const line of m[1].split('\n')) {
    const kv = line.match(/^([a-zA-Z_-]+):\s*(.*)$/);
    if (kv) fm[kv[1]] = kv[2];
  }
  return { fm, body: text.slice(m[0].length) };
}

// The lab has one marketplace, at the repository root.
const LAB = path.resolve(ROOT, '..', '..');

test('plugin manifest, marketplace and hooks.json are consistent', () => {
  const plugin = JSON.parse(fs.readFileSync(path.join(PLUGIN, '.claude-plugin', 'plugin.json'), 'utf8'));
  const market = JSON.parse(fs.readFileSync(path.join(LAB, '.claude-plugin', 'marketplace.json'), 'utf8'));
  assert.equal(market.plugins[0].name, plugin.name);
  assert.equal(market.plugins[0].version, plugin.version);
  assert.ok(fs.existsSync(path.join(LAB, market.plugins[0].source, '.claude-plugin', 'plugin.json')));
  const hooks = JSON.parse(fs.readFileSync(path.join(PLUGIN, 'hooks', 'hooks.json'), 'utf8'));
  for (const groups of Object.values(hooks.hooks)) {
    for (const g of groups) {
      for (const h of g.hooks) {
        const rel = h.command.match(/\$\{CLAUDE_PLUGIN_ROOT\}\/([^"]+)/)[1];
        assert.ok(fs.existsSync(path.join(PLUGIN, rel)), `hook script ${rel} exists`);
      }
    }
  }
});

test('every skill has SKILL.md with name + description, and names are unique', () => {
  const dir = path.join(PLUGIN, 'skills');
  const names = new Set();
  const skills = fs.readdirSync(dir).filter((d) => fs.statSync(path.join(dir, d)).isDirectory());
  assert.ok(skills.length >= 9, `expected >= 9 skills, got ${skills.length}`);
  for (const s of skills) {
    const { fm, body } = frontmatter(path.join(dir, s, 'SKILL.md'));
    assert.equal(fm.name, s, `skill folder ${s} matches name`);
    assert.ok(fm.description && fm.description.length > 40 && fm.description.length <= 1024, `${s} description length`);
    assert.ok(!names.has(fm.name));
    names.add(fm.name);
    // every relative markdown link inside a skill must resolve
    for (const m of body.matchAll(/\]\((?!https?:)([^)#]+)\)/g)) {
      assert.ok(fs.existsSync(path.join(dir, s, m[1])), `${s}: broken link ${m[1]}`);
    }
  }
});

test('every agent has name, description and an explicit tools list', () => {
  const dir = path.join(PLUGIN, 'agents');
  const agents = fs.readdirSync(dir).filter((f) => f.endsWith('.md'));
  assert.ok(agents.length >= 5);
  for (const a of agents) {
    const { fm } = frontmatter(path.join(dir, a));
    assert.equal(fm.name + '.md', a);
    assert.ok(fm.description, `${a} description`);
    assert.ok(fm.tools, `${a} declares tools (least privilege)`);
  }
});
