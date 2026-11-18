// `aik update --force` and init global skills: overwrite foreign or hand-edited installs without backup.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { ROOT, tmp, write, readFile, aik, TEST_AIK_HOME } from './helpers.mjs';
import { RULE_NAME } from '../src/home.mjs';
import { installGlobalRules } from '../src/globalrules.mjs';
import { installGlobalSkills, renderRouter } from '../src/globalskills.mjs';
import { update } from '../src/update.mjs';
import { upgradeWorkspace } from '../src/upgrade.mjs';
import { refreshGlobalSkills } from '../src/update.mjs';
import { PKG, home, installFromRemote, makeRemote, run } from './install-helpers.mjs';

const skills = () => tmp('cursor-skills-');
const ruleFile = (cursorDir) => path.join(cursorDir, `${RULE_NAME}.mdc`);

test('aik init from installed engine installs global skills; from clone skips with one line', () => {
  const { h, env } = home();
  const remote = makeRemote();
  assert.equal(installFromRemote(env, remote).status, 0);
  const ws = path.join(h, 'init-aik');
  const init = run(h, ['init', 'init-aik', ws, '--team', 'Init', '--no-git']);
  assert.equal(init.status, 0, init.stderr + init.stdout);
  assert.match(init.stdout, /Cursor commands \(\/aik and \/aik-<verb>/);
  assert.ok(fs.existsSync(path.join(h, '.cursor', 'skills', 'aik', 'SKILL.md')));

  const cloneOut = aik(['init', 'x-aik', path.join(tmp(), 'x'), '--no-git'], { env: { HOME: tmp('clone-h-') } });
  assert.match(cloneOut.stdout, /Cursor commands.*not installed.*not the engine in the aik home/);
});

test('update --check --force writes nothing and reports would force', async () => {
  const home = tmp('force-chk-home-');
  const cursorDir = path.join(home, '.cursor', 'rules');
  fs.mkdirSync(cursorDir, { recursive: true });
  write(path.join(cursorDir, `${RULE_NAME}.mdc`), 'foreign\n');
  const dir = path.join(home, '.cursor', 'skills');
  write(path.join(dir, 'aik-ask', 'SKILL.md'), '---\nname: aik-ask\n---\nforeign\n');
  const logs = [];
  const prev = process.env.HOME;
  process.env.HOME = home;
  try {
    await update({ check: true, force: true, log: (l) => logs.push(l), workspaces: false, engineRoot: ROOT, movedFrom: PKG.version });
  } finally { process.env.HOME = prev; }
  assert.match(logs.join('\n'), /would be forced/);
  assert.equal(readFile(path.join(cursorDir, `${RULE_NAME}.mdc`)), 'foreign\n');
});

test('force replaces foreign rule file and foreign skill folder; symlink removed, target untouched', () => {
  const cursorDir = path.join(tmp(), 'rules-force');
  fs.mkdirSync(cursorDir, { recursive: true });
  const realRule = path.join(tmp(), 'rule-target.mdc');
  write(realRule, 'keep\n');
  fs.symlinkSync(realRule, ruleFile(cursorDir));
  const dir = skills();
  const realSkill = path.join(tmp(), 'skill-target');
  fs.mkdirSync(realSkill);
  write(path.join(realSkill, 'SKILL.md'), 'keep skill\n');
  const askDir = path.join(dir, 'aik-ask');
  try { fs.rmSync(askDir, { recursive: true, force: true }); } catch { /* absent */ }
  fs.symlinkSync(realSkill, askDir);

  assert.equal(installGlobalRules({ engineRoot: ROOT, force: true, cursorDir }).find((r) => r.target === 'cursor')?.action, 'forced');
  assert.ok(readFile(ruleFile(cursorDir)).includes('aik-global-rule'));
  assert.equal(readFile(realRule), 'keep\n');
  assert.equal(installGlobalSkills({ engineRoot: ROOT, skillsDir: dir, force: true }).find((r) => r.name === 'aik-ask')?.action, 'forced');
  assert.equal(readFile(path.join(dir, 'aik-ask', 'SKILL.md')), renderRouter('ask'));
  assert.equal(readFile(path.join(realSkill, 'SKILL.md')), 'keep skill\n');
});

test('non-empty directory at rule path left alone under force', () => {
  const cursorDir = path.join(tmp(), 'rules-dir');
  const bad = ruleFile(cursorDir);
  fs.mkdirSync(bad, { recursive: true });
  write(path.join(bad, 'inside.md'), 'x\n');
  const row = installGlobalRules({ engineRoot: ROOT, force: true, cursorDir }).find((r) => r.target === 'cursor');
  assert.equal(row.action, 'foreign');
  assert.match(String(row.reason), /non-empty directory/);
});

test('Codex overridden stays unchanged under force', () => {
  const codexDir = path.join(tmp(), 'codex-ov');
  fs.mkdirSync(codexDir);
  write(path.join(codexDir, 'AGENTS.override.md'), 'wins\n');
  assert.equal(installGlobalRules({ engineRoot: ROOT, force: true, codexDir }).find((r) => r.target === 'codex')?.action, 'overridden');
});

test('force leaves unrelated skills and team workspace rules alone', async () => {
  const dir = skills();
  write(path.join(dir, 'my-skill', 'SKILL.md'), 'mine\n');
  installGlobalSkills({ engineRoot: ROOT, skillsDir: dir, force: true });
  assert.equal(readFile(path.join(dir, 'my-skill', 'SKILL.md')), 'mine\n');
  const ws = copyWs();
  write(path.join(ws, '.cursor', 'rules', 'team.mdc'), 'team\n');
  await upgradeWorkspace(ws, { force: true, engineRoot: ROOT });
  assert.equal(readFile(path.join(ws, '.cursor', 'rules', 'team.mdc')), 'team\n');
});

function copyWs() {
  const dir = path.join(tmp(), 'ws');
  assert.equal(aik(['init', 'f-aik', dir, '--team', 'F', '--no-git']).status, 0);
  return dir;
}

test('hand-edited engine file overwritten with no backup under force', async () => {
  const ws = copyWs();
  const file = path.join(ws, 'AGENTS.md');
  fs.writeFileSync(file, readFile(file) + '\nHAND EDIT\n');
  await upgradeWorkspace(ws, { force: true, engineRoot: ROOT });
  assert.ok(!fs.existsSync(path.join(ws, '.aik', 'backup')));
  assert.doesNotMatch(readFile(file), /HAND EDIT/);
});

test('second force run is idempotent', async () => {
  const ws = copyWs();
  fs.writeFileSync(path.join(ws, 'AGENTS.md'), readFile(path.join(ws, 'AGENTS.md')) + '\nEDIT\n');
  await upgradeWorkspace(ws, { force: true, engineRoot: ROOT });
  const snap = readFile(path.join(ws, 'AGENTS.md'));
  await upgradeWorkspace(ws, { force: true, engineRoot: ROOT });
  assert.equal(readFile(path.join(ws, 'AGENTS.md')), snap);
});

test('after-move hand-over keeps --force', () => {
  const { h, env } = home();
  const remote = makeRemote();
  assert.equal(installFromRemote(env, remote).status, 0);
  const r = run(h, ['update', '--after-move', PKG.version, '--force', '--no-workspaces']);
  assert.equal(r.status, 0, r.stderr + r.stdout);
  assert.match(r.stdout, /forced|already current/);
});