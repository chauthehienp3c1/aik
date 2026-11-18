// workspace record, global skill and doctor after install
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { ROOT, tmp, write, aik, minimalPath } from './helpers.mjs';

import { skillVerbs } from '../src/globalskills.mjs';

function expectedGlobalSkillNames() {
  return ['aik', ...skillVerbs(ROOT).map((v) => `aik-${v}`)].sort();
}
import { parse } from '../engine/scripts/lib/yaml-lite.mjs';
import { splitFrontmatter } from '../engine/scripts/lib/frontmatter.mjs';
import { PKG, TAG, INSTALL, MARK, gitc, tagAtHead, makeRemote, home, install, installFromRemote, run } from './install-helpers.mjs';

const snapshot = (dir) => fs.readdirSync(dir, { recursive: true }).filter((f) => !f.includes('.git/') && !f.endsWith('.git')).sort().join('\n');



test('update leaves a skill folder that is not ours alone', () => {
  const { h, env } = home();
  const remote = makeRemote();
  assert.equal(install({ ...env, AIK_REPO_URL: remote.url }).status, 0);
  fs.rmSync(path.join(h, '.cursor/skills/aik'), { recursive: true });
  write(path.join(h, '.cursor/skills/aik/SKILL.md'), 'someone else\n');
  const pj = JSON.parse(fs.readFileSync(path.join(remote.dir, 'package.json'), 'utf8'));
  pj.version = '9.9.9';
  fs.writeFileSync(path.join(remote.dir, 'package.json'), JSON.stringify(pj));
  gitc(remote.dir, 'commit', '-q', '-am', 'later');
  tagAtHead(remote.dir, 'v9.9.9');
  const r = run(h, ['update']);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /is not the aik skill/);
  assert.equal(fs.readFileSync(path.join(h, '.cursor/skills/aik/SKILL.md'), 'utf8'), 'someone else\n');
});

test('the installer leaves a /aik-<verb> folder that is not ours alone and says so; the rest is installed', () => {
  const { h, env } = home();
  write(path.join(h, '.cursor/skills/aik-ask/SKILL.md'), '---\nname: aik-ask\n---\nsomeone else\'s\n');
  write(path.join(h, '.cursor/skills/my-skill/SKILL.md'), 'unrelated\n');
  const r = install({ ...env, AIK_REPO_URL: makeRemote().url });
  assert.equal(r.status, 0, r.out);
  assert.match(r.out, /note: .*aik-ask exists and is not an aik skill, so it was left alone \(\/aik-ask will not be available\)/);
  assert.equal(fs.readFileSync(path.join(h, '.cursor/skills/aik-ask/SKILL.md'), 'utf8'), '---\nname: aik-ask\n---\nsomeone else\'s\n');
  assert.equal(fs.readFileSync(path.join(h, '.cursor/skills/my-skill/SKILL.md'), 'utf8'), 'unrelated\n');
  assert.ok(fs.existsSync(path.join(h, '.cursor/skills/aik-onboard/SKILL.md')));
  assert.match(r.out, /Cursor commands: 18 \/aik-<verb> commands/);
});

test('update installs and refreshes the fourteen global skills in one run, removes only its own, and restores routers a machine from an older engine never got', () => {
  const { h, env } = home();
  const remote = makeRemote();
  assert.equal(installFromRemote({ ...env, AIK_REPO_URL: remote.url }, remote).status, 0);
  const dir = path.join(h, '.cursor/skills');
  const own = fs.readdirSync(dir).sort();
  assert.deepEqual(own, expectedGlobalSkillNames(), own.join(' '));
  // an older machine: no routers yet, a router of ours for a verb that no longer exists, and other people's folders
  for (const n of own.filter((x) => x !== 'aik')) fs.rmSync(path.join(dir, n), { recursive: true });
  write(path.join(dir, 'aik-ghost/SKILL.md'), '<!-- aik-global-skill: installed by aik -->\nold router\n');
  write(path.join(dir, 'aik-notours/SKILL.md'), 'someone else\n');
  write(path.join(dir, 'my-skill/SKILL.md'), 'unrelated\n');
  let r = run(h, ['update', '--check']);
  assert.equal(r.status, 0, r.stderr);
  assert.ok(!fs.existsSync(path.join(dir, 'aik-ask')), '--check writes nothing');
  r = run(h, ['update']);
  assert.equal(r.status, 0, r.stderr);
  assert.ok(fs.existsSync(path.join(dir, 'aik-ask', 'SKILL.md')), 'update restores missing routers');
  assert.ok(!fs.existsSync(path.join(dir, 'aik-ghost')), 'update removes obsolete routers of ours');
  assert.deepEqual(fs.readdirSync(dir).sort(), [...own, 'aik-notours', 'my-skill'].sort());
  assert.equal(fs.readFileSync(path.join(dir, 'aik-notours/SKILL.md'), 'utf8'), 'someone else\n');
  assert.equal(fs.readFileSync(path.join(dir, 'my-skill/SKILL.md'), 'utf8'), 'unrelated\n');
  // a later release refreshes a router whose template changed
  const tpl = path.join(remote.dir, 'global/router.template.md');
  write(tpl, fs.readFileSync(tpl, 'utf8') + '\nA line from a later release.\n');
  const pj = JSON.parse(fs.readFileSync(path.join(remote.dir, 'package.json'), 'utf8'));
  pj.version = '9.9.9';
  fs.writeFileSync(path.join(remote.dir, 'package.json'), JSON.stringify(pj, null, 2) + '\n');
  gitc(remote.dir, 'commit', '-q', '-am', 'later');
  tagAtHead(remote.dir, 'v9.9.9');
  r = run(h, ['update']);
  assert.equal(r.status, 0, r.stderr);
  assert.match(fs.readFileSync(path.join(dir, 'aik-ask', 'SKILL.md'), 'utf8'), /A line from a later release/);
  assert.match(fs.readFileSync(path.join(dir, 'aik-verify/SKILL.md'), 'utf8'), /A line from a later release/);
  // doctor on the installed engine reports them present
  const wsDir = path.join(h, 'fjord-aik');
  assert.equal(run(h, ['init', 'fjord-aik', wsDir, '--team', 'Fjord']).status, 0);
  assert.match(run(h, ['doctor', wsDir, '--skip-tools']).stdout, /ok {4}the global Cursor commands are installed \(\/aik and \d+ \/aik-<verb> routers\)/);
  fs.rmSync(path.join(dir, 'aik-own'), { recursive: true });
  assert.match(run(h, ['doctor', wsDir, '--skip-tools']).stdout, /warn {2}the global Cursor commands are not installed for: \/aik-own\. Run `aik update`/);
});

test('aik list and add: only what init or add recorded; a moved folder is reported, not dropped; add rejects non-workspaces', () => {
  const ah = tmp('ah-');
  const env = { AIK_HOME: ah };
  assert.match(aik(['list'], { env }).stdout, /No workspaces recorded/);
  const base = tmp();
  assert.equal(aik(['init', 'alpha-aik', path.join(base, 'alpha'), '--team', 'Alpha'], { env }).status, 0);
  const cloned = path.join(base, 'cloned');
  fs.cpSync(path.join(base, 'alpha'), cloned, { recursive: true });
  assert.equal(aik(['add', cloned], { env }).status, 0);
  assert.equal(aik(['add', cloned], { env }).status, 0);
  let list = aik(['list'], { env }).stdout;
  assert.equal((list.match(/alpha-aik/g) ?? []).length, 2, 'added once per folder, not twice');
  fs.rmSync(cloned, { recursive: true });
  list = aik(['list'], { env }).stdout;
  assert.match(list, /folder not found/);
  const notWs = path.join(base, 'plain');
  fs.mkdirSync(notWs);
  fs.writeFileSync(path.join(notWs, 'app.txt'), 'not starter-only\n');
  const r = aik(['add', notWs], { env });
  assert.notEqual(r.status, 0);
  assert.match(r.stderr, /not an aik workspace/);
  const rec = fs.readFileSync(path.join(ah, 'workspaces.json'), 'utf8');
  assert.ok(!rec.includes(notWs));
});

test('the global /aik skill is valid, owned by a marker, and only uses commands that exist', () => {
  const file = path.join(ROOT, 'global/skills/aik/SKILL.md');
  const text = fs.readFileSync(file, 'utf8');
  const { data } = splitFrontmatter(text);
  assert.equal(data.name, 'aik');
  assert.ok(data.description.length > 40 && data.description.length < 1024);
  assert.doesNotThrow(() => parse(text.split('---')[1], { numbers: false }));
  assert.match(text, /aik-global-skill/);
  assert.ok(!/\bsudo\b/.test(text));
  const cmds = new Set([...text.matchAll(/`aik ([a-z][a-z-]*)/g)].map((m) => m[1]));
  const known = new Set(['init', 'add', 'list', 'upgrade', 'update', 'doctor', 'status', 'resolve', 'use', 'publish']);
  for (const c of cmds) assert.ok(known.has(c), `the skill mentions \`aik ${c}\`, which is not a command`);
  // it must not shadow or duplicate a workspace skill
  assert.ok(!fs.existsSync(path.join(ROOT, 'engine/skills/aik')));
});

test('update --check reports, and update repairs, an installed command that is not on PATH; opt-out only reports', () => {
  const { h, env } = home();
  const base = '/usr/bin:/bin:' + path.dirname(process.execPath);
  assert.equal(install({ ...env, AIK_NO_MODIFY_PATH: '1', AIK_REPO_URL: makeRemote().url, PATH: base }).status, 0);
  assert.ok(!fs.existsSync(path.join(h, '.zshrc')));
  const outside = { PATH: base, SHELL: '/bin/zsh' };
  let r = run(h, ['update', '--check'], outside);
  assert.match(r.stdout, /warning: .*is not on your PATH.*command not found: aik/, r.stdout + r.stderr);
  assert.ok(!fs.existsSync(path.join(h, '.zshrc')), '--check edits nothing');
  r = run(h, ['update'], { ...outside, AIK_NO_MODIFY_PATH: '1' });
  assert.match(r.stdout, /AIK_NO_MODIFY_PATH is set, so no startup file was edited/);
  assert.ok(!fs.existsSync(path.join(h, '.zshrc')));
  r = run(h, ['update'], outside);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /Added .*\.local\/bin to your PATH in ~\/\.zshrc/);
  assert.match(r.stdout, /For this terminal, run: source ~\/\.zshrc/);
  assert.equal(fs.readFileSync(path.join(h, '.zshrc'), 'utf8'), `${MARK}\nexport PATH="$HOME/.local/bin:$PATH"\n`);
  r = run(h, ['update'], outside);
  assert.match(r.stdout, /already puts/);
  assert.equal(fs.readFileSync(path.join(h, '.zshrc'), 'utf8').split(MARK).length, 2, 'one marked line, not two');
  // on PATH: silent
  r = run(h, ['update'], { PATH: `${h}/.local/bin:${base}`, SHELL: '/bin/zsh' });
  assert.ok(!/PATH/.test(r.stdout), r.stdout);
});

test('aik doctor warns, with the fix, when the installed command is not on PATH, and says ok when it is', () => {
  const { h, env } = home();
  assert.equal(install({ ...env, AIK_REPO_URL: makeRemote().url }).status, 0);
  const wsDir2 = path.join(h, 'fjord-aik');
  assert.equal(run(h, ['init', 'fjord-aik', wsDir2, '--team', 'Fjord Freight']).status, 0);
  const ws = wsDir2;
  let r = run(h, ['doctor', ws], { PATH: minimalPath(), SHELL: '/bin/zsh' });
  assert.equal(r.status, 0, 'a PATH warning is not a failure: ' + r.stdout);
  assert.match(r.stdout, /warn {2}.*\.local\/bin\/aik exists but .*\.local\/bin is not on your PATH.*update.*export PATH="\$HOME\/\.local\/bin:\$PATH"/);
  r = run(h, ['doctor', ws], { PATH: `${h}/.local/bin:${minimalPath()}` });
  assert.match(r.stdout, /ok {4}the aik command is on your PATH/);
  // an engine that is not the installed one (a clone run by hand) says nothing about PATH
  r = spawnSync(process.execPath, [path.join(ROOT, 'bin', 'aik'), 'doctor', ws], { encoding: 'utf8', env: { ...process.env, HOME: h, AIK_HOME: path.join(h, '.aik') } });
  assert.ok(!/your PATH/.test(r.stdout), r.stdout);
});
