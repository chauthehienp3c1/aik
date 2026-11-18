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
import { renderTemplate } from '../src/init.mjs';
import { renderReadme } from '../src/readme.mjs';
import { textHash } from '../src/placeholders.mjs';
import { PKG, home, installFromRemote, makeRemote, run } from './install-helpers.mjs';

const README_HIST = JSON.parse(fs.readFileSync(path.join(ROOT, 'src', 'readme-history.json'), 'utf8'));
const oldReadme = (version, name, team) => renderTemplate(README_HIST[version], { name, team, engine_version: version.slice(1), engine_source: 'https://github.com/chauthehienp3c1/aik', schema_version: '1', date: '2026-11-15' });
const KB_PAGE = 'kb/delivery/overview.md';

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
  const rulePath = path.join(cursorDir, `${RULE_NAME}.mdc`);
  write(rulePath, 'foreign\n');
  const skillsDir = path.join(home, '.cursor', 'skills');
  fs.mkdirSync(skillsDir, { recursive: true });
  const foreignSkill = path.join(skillsDir, 'aik-ask', 'SKILL.md');
  write(foreignSkill, '---\nname: aik-ask\n---\nforeign\n');
  const codexDir = path.join(home, '.codex');
  fs.mkdirSync(codexDir, { recursive: true });
  const userAgents = path.join(tmp(), 'codex-user-agents.md');
  write(userAgents, 'my codex instructions\n');
  const agentsLink = path.join(codexDir, 'AGENTS.md');
  fs.symlinkSync(userAgents, agentsLink);
  const snap = {
    rule: readFile(rulePath),
    skill: readFile(foreignSkill),
    agents: readFile(userAgents),
    link: fs.lstatSync(agentsLink).isSymbolicLink(),
  };
  const logs = [];
  const prev = process.env.HOME;
  process.env.HOME = home;
  try {
    await update({ check: true, force: true, log: (l) => logs.push(l), workspaces: false, engineRoot: ROOT, movedFrom: PKG.version });
  } finally { process.env.HOME = prev; }
  assert.match(logs.join('\n'), /would be forced/);
  assert.equal(readFile(rulePath), snap.rule);
  assert.equal(readFile(foreignSkill), snap.skill);
  assert.equal(readFile(userAgents), snap.agents);
  assert.ok(fs.lstatSync(agentsLink).isSymbolicLink());
  installGlobalRules({ engineRoot: ROOT, dryRun: true, force: true, cursorDir, codexDir });
  installGlobalSkills({ engineRoot: ROOT, dryRun: true, force: true, skillsDir });
  assert.equal(readFile(rulePath), snap.rule);
  assert.equal(readFile(foreignSkill), snap.skill);
  assert.equal(readFile(userAgents), snap.agents);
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

test('Codex symlinked AGENTS.md stays foreign under force; link and target unchanged', () => {
  const codexDir = path.join(tmp(), 'codex-symlink');
  fs.mkdirSync(codexDir);
  const userFile = path.join(tmp(), 'user-codex.md');
  write(userFile, 'keep my words\n');
  const agents = path.join(codexDir, 'AGENTS.md');
  fs.symlinkSync(userFile, agents);
  const row = installGlobalRules({ engineRoot: ROOT, force: true, codexDir }).find((r) => r.target === 'codex');
  assert.equal(row.action, 'foreign');
  assert.ok(fs.lstatSync(agents).isSymbolicLink());
  assert.equal(readFile(userFile), 'keep my words\n');
});

test('Codex hard-linked AGENTS.md stays foreign under force', () => {
  const codexDir = path.join(tmp(), 'codex-hardlink');
  fs.mkdirSync(codexDir);
  const canonical = path.join(codexDir, 'my-agents.md');
  write(canonical, 'shared body\n');
  const agents = path.join(codexDir, 'AGENTS.md');
  fs.linkSync(canonical, agents);
  const row = installGlobalRules({ engineRoot: ROOT, force: true, codexDir }).find((r) => r.target === 'codex');
  assert.equal(row.action, 'foreign');
  assert.match(String(row.reason), /hard link/);
  assert.equal(readFile(canonical), 'shared body\n');
  assert.equal(readFile(agents), 'shared body\n');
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

test('force leaves edited README and edited placeholder kb page alone; still rewrites engine files and updates pins', async () => {
  const ws = copyWs();
  const readmeSnap = readFile(path.join(ws, 'README.md')) + '\nOur on-call rota.\n';
  fs.writeFileSync(path.join(ws, 'README.md'), readmeSnap);
  const kbAbs = path.join(ws, KB_PAGE);
  const oldPlaceholder = `${readFile(kbAbs).trimEnd()}\n\nOld wording.\n`;
  const kbSnap = `${oldPlaceholder}Team wording.\n`;
  const lockPath = path.join(ws, '.aik', 'engine.lock.json');
  const lock = JSON.parse(readFile(lockPath));
  lock.placeholders[KB_PAGE] = textHash(oldPlaceholder);
  fs.writeFileSync(lockPath, JSON.stringify(lock, null, 2) + '\n');
  fs.writeFileSync(kbAbs, kbSnap);
  const agents = path.join(ws, 'AGENTS.md');
  fs.writeFileSync(agents, readFile(agents) + '\nHAND EDIT\n');
  await upgradeWorkspace(ws, { force: true, engineRoot: ROOT });
  assert.equal(readFile(path.join(ws, 'README.md')), readmeSnap);
  assert.equal(readFile(kbAbs), kbSnap);
  assert.ok(!fs.existsSync(path.join(ws, '.aik', 'backup')));
  assert.doesNotMatch(readFile(agents), /HAND EDIT/);
  const lockAfter = JSON.parse(readFile(lockPath));
  assert.equal(lockAfter.engine_version, PKG.version);
  const cfg = readFile(path.join(ws, 'aik.config.yaml'));
  assert.match(cfg, new RegExp(`engine_version:\\s*"?${PKG.version.replace(/\./g, '\\.')}"?`));
});

test('force still refreshes an unedited README from an earlier release', async () => {
  const ws = copyWs();
  fs.writeFileSync(path.join(ws, 'README.md'), oldReadme('v0.3.0', 'f-aik', 'F'));
  const lockPath = path.join(ws, '.aik', 'engine.lock.json');
  const lock = JSON.parse(readFile(lockPath));
  delete lock.rendered;
  fs.writeFileSync(lockPath, JSON.stringify(lock, null, 2) + '\n');
  await upgradeWorkspace(ws, { force: true, engineRoot: ROOT });
  assert.equal(readFile(path.join(ws, 'README.md')), renderReadme(ROOT, { name: 'f-aik', team: 'F' }));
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

test('bin/aik update -f and --force with --check parse and report force', () => {
  const { h, env } = home();
  const remote = makeRemote();
  assert.equal(installFromRemote(env, remote).status, 0);
  for (const flag of ['-f', '--force']) {
    const r = run(h, ['update', flag, '--check', '--no-workspaces']);
    const out = r.stderr + r.stdout;
    assert.doesNotMatch(out, /Unknown option/);
    assert.equal(r.status, 0, out);
    assert.match(out, /forced|already current|would be forced/);
  }
  const throwaway = tmp('aik-force-cli-');
  const cli = aik(['update', '-f', '--check', '--no-workspaces'], { env: { HOME: throwaway, AIK_HOME: path.join(throwaway, '.aik') } });
  const cliOut = cli.stderr + cli.stdout;
  assert.doesNotMatch(cliOut, /Unknown option/);
});