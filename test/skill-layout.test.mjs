// Where a workspace keeps the skills' instructions: `aik init` scaffolds `.aik/skills/<verb>/`, `aik upgrade` moves a workspace
// from the old `.cursor/skills/aik-<verb>/` layout without touching anything that is not the engine's, and the old layout is
// pointed out (doctor, status) and still usable (aik resolve --verb) until it is upgraded.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { aik, tmp, write, readFile, copyDemo, ROOT, initWorkspaceCopy } from './helpers.mjs';
import { upgradeWorkspace } from '../src/upgrade.mjs';
import { managedFileMap } from '../src/managed.mjs';
import { sha256File, walk } from '../engine/scripts/lib/fs-safe.mjs';
import { isManagedPath } from '../engine/scripts/lib/lock.mjs';
import { legacyNestedSkills, locateSkill, AIK_VERBS } from '../engine/scripts/lib/skill-layout.mjs';
import { skillFor, resolveReport } from '../src/resolve.mjs';
import { standardsDir } from '../src/globalrules.mjs';

const VERBS = AIK_VERBS;
const COMPANIONS = ['onboard/inventory-onboard.md', 'onboard/role-guides.md', 'own/question-guides.md', 'verify/verifier-brief.md', 'verify/completeness-brief.md'];
const lockOf = (ws) => JSON.parse(readFile(path.join(ws, '.aik', 'engine.lock.json')));
const writeLock = (ws, lock) => fs.writeFileSync(path.join(ws, '.aik', 'engine.lock.json'), JSON.stringify(lock, null, 2) + '\n');

function initWs(name = 'team-x', team = 'Team X') {
  const dir = path.join(tmp(), name);
  const r = initWorkspaceCopy(name, dir, ['--team', team], { env: { AIK_HOME: tmp('aik-home-') } });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  return dir;
}

/** Turn a new workspace into one as 0.9.3 left it: the skills nested in .cursor/skills/aik-<verb>/, listed in the lock that way, pinned to 0.9.3. */
function makeLegacy(ws) {
  const lock = lockOf(ws);
  for (const rel of Object.keys(lock.files)) {
    if (!rel.startsWith('.aik/skills/')) continue;
    const old = rel.replace(/^\.aik\/skills\//, '.cursor/skills/aik-');
    fs.mkdirSync(path.join(ws, path.dirname(old)), { recursive: true });
    fs.renameSync(path.join(ws, rel), path.join(ws, old));
    lock.files[old] = lock.files[rel];
    delete lock.files[rel];
  }
  fs.rmSync(path.join(ws, '.aik', 'skills'), { recursive: true });
  lock.engine_version = '0.9.3';
  writeLock(ws, lock);
  const cfg = path.join(ws, 'aik.config.yaml');
  fs.writeFileSync(cfg, readFile(cfg).replace(/engine_version: "[^"]+"/, 'engine_version: "0.9.3"'));
  return lock;
}
const upgrade = async (ws, check = false) => {
  const lines = [];
  const r = await upgradeWorkspace(ws, { check, log: (l) => lines.push(l) });
  return { ...r, lines: lines.join('\n') };
};

// ---- init ----------------------------------------------------------------------------------------------------------------

test('init puts every verb\'s instructions under .aik/skills/<verb>/ with its companion files, lists them in the lock, and creates no .cursor/skills/aik-*', () => {
  const ws = initWs();
  for (const verb of VERBS) assert.ok(fs.existsSync(path.join(ws, '.aik', 'skills', verb, 'SKILL.md')), verb);
  for (const c of COMPANIONS) assert.ok(fs.existsSync(path.join(ws, '.aik', 'skills', c)), c);
  assert.ok(!fs.existsSync(path.join(ws, '.cursor', 'skills')), 'no nested skills for Cursor to show');
  const files = Object.keys(lockOf(ws).files);
  assert.equal(files.filter((f) => f.startsWith('.aik/skills/')).length, VERBS.length + COMPANIONS.length);
  assert.deepEqual(files.filter((f) => f.startsWith('.cursor/')), []);
  for (const f of files) assert.equal(lockOf(ws).files[f], sha256File(path.join(ws, f)), `${f}: the lock's hash is the file's`);
  // the instruction text is the engine's, byte for byte, and keeps its own frontmatter
  assert.equal(readFile(path.join(ws, '.aik/skills/ask/SKILL.md')), readFile(path.join(ROOT, 'engine/skills/aik-ask/SKILL.md')));
  assert.match(readFile(path.join(ws, '.aik/skills/ask/SKILL.md')), /^---\nname: aik-ask\n/);
});

test('the engine ships .aik/skills/ as a managed path, and still knows the old prefix so that upgrade can remove the engine\'s old copies', () => {
  const map = managedFileMap();
  assert.ok(map.has('.aik/skills/verify/verifier-brief.md'));
  assert.ok([...map.keys()].every((k) => !k.startsWith('.cursor/')));
  assert.ok(isManagedPath('.aik/skills/ask/SKILL.md'));
  assert.ok(isManagedPath('.cursor/skills/aik-ask/SKILL.md'));
  assert.ok(!isManagedPath('.cursor/skills/my-own-skill/SKILL.md'), 'a team\'s own skill is never engine-managed');
});

test('no skill, rule or doc the engine ships still points at the old location, and every .aik/skills path they name exists', () => {
  const ws = initWs();
  const files = [...walk(path.join(ROOT, 'engine', 'skills')).map((f) => path.join(ROOT, 'engine', 'skills', f)), path.join(ROOT, 'engine', 'AGENTS.md'), path.join(ROOT, 'engine', 'WORKING-AGREEMENT.md'), path.join(ROOT, 'workspace-template', 'README.md'), ...['workspace.md', 'status.md', 'sources.md', 'refresh.md', 'publishing.md', 'explore.md'].map((d) => path.join(ROOT, 'docs', d))];
  for (const f of files.filter((x) => x.endsWith('.md'))) {
    const t = readFile(f);
    assert.doesNotMatch(t.replace(/`\.cursor\/skills\/`|\.cursor\/skills\/aik-\*`?/g, ''), /\.cursor\/skills\/aik-[a-z]/, `${path.relative(ROOT, f)} points at the old nested location`);
    for (const m of t.matchAll(/\.aik\/skills\/([a-z-]+)\/([A-Za-z-]+\.md)/g)) assert.ok(fs.existsSync(path.join(ws, '.aik', 'skills', m[1], m[2])), `${path.relative(ROOT, f)}: .aik/skills/${m[1]}/${m[2]}`);
  }
  assert.doesNotMatch(readFile(path.join(ROOT, 'engine/scripts/explore.mjs')), /\.cursor\/skills/);
  assert.doesNotMatch(readFile(path.join(ROOT, 'engine/scripts/explore.mjs')), /GUIDE_HEADING|role-guides/, 'explore no longer dispatches on a role guide');
});

test('the managed AGENTS.md lists each verb with its .aik/skills path, so an agent without the global commands can still "run onboard" from the file', () => {
  const ws = initWs();
  const agents = readFile(path.join(ws, 'AGENTS.md'));
  for (const verb of VERBS) {
    const row = new RegExp(`\\| \`${verb}\` \\| \`\\.aik/skills/${verb}/SKILL\\.md\` \\|`);
    assert.match(agents, row, verb);
    assert.ok(fs.existsSync(path.join(ws, '.aik', 'skills', verb, 'SKILL.md')), `${verb}: the listed file exists in a new workspace`);
  }
  assert.match(agents, /cloud or remote agent, a teammate without aik installed\), "run onboard" means: read `\.aik\/skills\/onboard\/SKILL\.md`/);
  assert.match(agents, /Never copy a skill into `\.cursor\/skills\/`/);
});

test('verify\'s briefs and onboard\'s link to ingest name the new paths, and explore needs no role guide', () => {
  const verify = readFile(path.join(ROOT, 'engine/skills/aik-verify/SKILL.md'));
  assert.ok(verify.includes('`.aik/skills/verify/verifier-brief.md`') && verify.includes('`.aik/skills/verify/completeness-brief.md`'));
  assert.ok(readFile(path.join(ROOT, 'engine/skills/aik-onboard/SKILL.md')).includes('`.aik/skills/ingest/SKILL.md`'));
  const demo = copyDemo();
  const out = aik(['explore', 'candidates', '--role', 'developer'], { cwd: demo, env: { AIK_HOME: tmp() } });
  assert.equal(out.status, 0, out.stderr);
  assert.match(out.stdout, /Material to draw questions from, for a person who is developer/);
  assert.doesNotMatch(out.stdout, /its guide|role-guides/);
});

// ---- upgrade from the old layout --------------------------------------------------------------------------------------------

test('upgrade moves a 0.9.3 workspace to .aik/skills/: engine copies removed, a hand-edited one backed up, a non-aik skill and a team file untouched, lock rewritten', async () => {
  const ws = initWs();
  makeLegacy(ws);
  assert.deepEqual(legacyNestedSkills(ws), VERBS.map((v) => `aik-${v}`));
  // what a team might have: its own skill, a hand-edit of an engine skill, a file of its own inside an engine folder
  write(path.join(ws, '.cursor/skills/our-release-notes/SKILL.md'), '---\nname: our-release-notes\ndescription: ours\n---\nTeam skill.\n');
  write(path.join(ws, '.cursor/skills/our-release-notes/helper.md'), 'team helper\n');
  fs.appendFileSync(path.join(ws, '.cursor/skills/aik-ask/SKILL.md'), '\nTEAM HAND EDIT\n');
  write(path.join(ws, '.cursor/skills/aik-onboard/team-notes.md'), 'a team file next to an engine skill\n');
  write(path.join(ws, '.cursor/rules/team.mdc'), 'team rule\n');

  const check = await upgrade(ws, true);
  assert.equal(check.applied, false);
  assert.ok(check.changes > 0);
  assert.match(check.lines, /skills move from \.cursor\/skills\/aik-\* to \.aik\/skills\//);
  assert.match(check.lines, /edited by hand \(will be backed up to \.aik\/backup\/ first\): \.cursor\/skills\/aik-ask\/SKILL\.md/);
  assert.ok(fs.existsSync(path.join(ws, '.cursor/skills/aik-ask/SKILL.md')) && !fs.existsSync(path.join(ws, '.aik/skills')), '--check changes nothing');

  const r = await upgrade(ws);
  assert.equal(r.applied, true);
  for (const verb of VERBS) assert.ok(fs.existsSync(path.join(ws, '.aik/skills', verb, 'SKILL.md')), verb);
  for (const c of COMPANIONS) assert.ok(fs.existsSync(path.join(ws, '.aik/skills', c)), c);
  assert.equal(readFile(path.join(ws, '.aik/skills/ask/SKILL.md')), readFile(path.join(ROOT, 'engine/skills/aik-ask/SKILL.md')), 'the hand edit did not survive in the managed copy');
  // the engine's old files are gone ...
  for (const verb of VERBS) assert.ok(!fs.existsSync(path.join(ws, '.cursor/skills', `aik-${verb}`, 'SKILL.md')), `old ${verb}`);
  assert.ok(!fs.existsSync(path.join(ws, '.cursor/skills/aik-ask')), 'an emptied engine folder is removed');
  // ... the hand-edited one is in the backup, byte for byte ...
  const backups = fs.readdirSync(path.join(ws, '.aik', 'backup'));
  assert.equal(backups.length, 1);
  assert.match(readFile(path.join(ws, '.aik/backup', backups[0], '.cursor/skills/aik-ask/SKILL.md')), /TEAM HAND EDIT/);
  // ... and nothing that is not the engine's was touched
  assert.equal(readFile(path.join(ws, '.cursor/skills/our-release-notes/SKILL.md')), '---\nname: our-release-notes\ndescription: ours\n---\nTeam skill.\n');
  assert.equal(readFile(path.join(ws, '.cursor/skills/our-release-notes/helper.md')), 'team helper\n');
  assert.equal(readFile(path.join(ws, '.cursor/skills/aik-onboard/team-notes.md')), 'a team file next to an engine skill\n');
  assert.equal(readFile(path.join(ws, '.cursor/rules/team.mdc')), 'team rule\n');
  // the lock names the new files and none of the old ones, and pins the new version
  const lock = lockOf(ws);
  assert.equal(lock.engine_version, JSON.parse(readFile(path.join(ROOT, 'package.json'))).version);
  assert.equal(Object.keys(lock.files).filter((f) => f.startsWith('.aik/skills/')).length, VERBS.length + COMPANIONS.length);
  assert.deepEqual(Object.keys(lock.files).filter((f) => f.startsWith('.cursor/')), []);
  assert.match(readFile(path.join(ws, 'aik.config.yaml')), new RegExp(`engine_version: "${lock.engine_version.replace(/\./g, '\\.')}"`));
  // a second upgrade has nothing to do, and the old-layout warning is gone (a team file next to a removed skill hides nothing)
  assert.equal((await upgrade(ws)).changes, 0);
  assert.deepEqual(legacyNestedSkills(ws), []);
});

test('upgrade from the old layout keeps every other kind of change as before: a team page edit, config and roles stay the team\'s', async () => {
  const ws = initWs();
  makeLegacy(ws);
  write(path.join(ws, 'roles', 'developer.md'), '# Developer\n\nTEAM ROLE EDIT\n');
  const cfg = readFile(path.join(ws, 'aik.config.yaml'));
  await upgrade(ws);
  assert.equal(readFile(path.join(ws, 'roles', 'developer.md')), '# Developer\n\nTEAM ROLE EDIT\n');
  assert.equal(readFile(path.join(ws, 'aik.config.yaml')).replace(/engine_version: "[^"]+"/, ''), cfg.replace(/engine_version: "[^"]+"/, ''));
});

// ---- the old layout is pointed out, and a router can still work with it -----------------------------------------------------------

test('doctor and status point out nested skills that can hide the global commands; a team\'s own aik-named skill that hides nothing is not reported', async () => {
  const ws = initWs();
  const env = { AIK_HOME: tmp('aik-home-') };
  assert.doesNotMatch(aik(['doctor', ws, '--skip-tools'], { env }).stdout, /skills still in \.cursor\/skills/);
  write(path.join(ws, '.cursor/skills/aik-ask/SKILL.md'), '---\nname: aik-ask\n---\nlocal copy\n');
  write(path.join(ws, '.cursor/skills/aik-our-thing/SKILL.md'), '---\nname: aik-our-thing\n---\nours\n');
  const d = aik(['doctor', ws, '--skip-tools'], { env });
  assert.equal(d.status, 0, 'a warning, not a failure');
  assert.match(d.stdout, /warn {2}skills still in \.cursor\/skills\/ \(aik-ask\): Cursor shows them instead of the global \/aik-\* commands of the same name/);
  assert.doesNotMatch(d.stdout, /aik-our-thing/);
  const s = aik(['status'], { cwd: ws, env });
  assert.equal(s.status, 0, s.stderr);
  assert.match(s.stderr, /note: this workspace still has skills in \.cursor\/skills\/ \(aik-ask\)\..*`aik update` moves them to \.aik\/skills\//);
  assert.doesNotMatch(s.stdout, /still has skills/, 'stdout stays the script\'s');
  // an old workspace: the same warnings, from the engine you run
  const old = initWs('old-aik', 'Old');
  makeLegacy(old);
  assert.match(aik(['doctor', old, '--skip-tools'], { env }).stdout, /skills still in \.cursor\/skills\/ \(aik-add, aik-ask/);
  assert.match(aik(['status'], { cwd: old, env }).stderr, /still has skills in \.cursor\/skills\/ \(aik-add, aik-ask/);
});

test('router fallback for a workspace that is not upgraded: a legacy copy is followed with an upgrade notice, no copy at all stops with one; a current one says nothing', () => {
  const ws = initWs();
  const ws1 = { name: 'team-x', team: 'Team X', path: ws, engine_version: '0.10.0' };
  assert.deepEqual(skillFor(ws1, 'ask'), { layout: 'current', file: path.join(ws, '.aik/skills/ask/SKILL.md'), message: null });

  const old = initWs('old-aik', 'Old');
  makeLegacy(old);
  const w2 = { name: 'old-aik', team: 'Old', path: old, engine_version: '0.9.3' };
  const legacy = skillFor(w2, 'ask');
  assert.equal(legacy.layout, 'legacy');
  assert.equal(legacy.file, path.join(old, '.cursor/skills/aik-ask/SKILL.md'));
  assert.match(legacy.message, /still keeps this skill in \.cursor\/skills\/aik-ask\/.*layout before 0\.10\.0.*run `aik update`, to move it/);
  assert.match(legacy.message, /hide the global \/aik-ask command/);

  // an engine so old it has neither
  fs.rmSync(path.join(old, '.cursor/skills/aik-brief'), { recursive: true });
  const none = skillFor(w2, 'brief');
  assert.equal(none.layout, 'missing');
  assert.equal(none.file, null);
  assert.match(none.message, /old-aik \(it is on engine 0\.9\.3\) has no brief skill: its engine predates \.aik\/skills\/\. Run `aik update`, then try again\. Nothing was done\./);
  assert.throws(() => skillFor(w2, 'frobnicate'), /not an aik skill/);
  assert.equal(locateSkill(old, 'ask').layout, 'legacy');

  // the same through the command a router calls
  const home = tmp('aik-home-');
  assert.equal(aik(['add', old], { env: { AIK_HOME: home } }).status, 0);
  const r = aik(['resolve', '--json', '--verb', 'brief'], { cwd: old, env: { AIK_HOME: home } });
  assert.equal(r.status, 0, 'the workspace was found; the skill file is what is missing');
  const j = JSON.parse(r.stdout);
  assert.deepEqual([j.skill.layout, j.skill.file], ['missing', null]);
  assert.match(j.skill.message, /`aik update`/);
  assert.ok(j.legacy_nested_skills.includes('aik-ask'));
  assert.equal(JSON.parse(aik(['resolve', '--json', '--verb', 'ask'], { cwd: old, env: { AIK_HOME: home } }).stdout).skill.layout, 'legacy');
  assert.equal(resolveReport({ cwd: tmp('elsewhere-'), home, env: {}, verb: 'ask', name: 'team-x' }).status, 'unknown-name', 'a workspace nobody added is not named by --ws');
  assert.equal(resolveReport({ cwd: ws, home, env: {}, verb: 'ask', name: 'team-x' }).status, 'ok', 'but the one you are standing in always is');
});

test('resolve ok JSON carries standards_dir for playbook paths', () => {
  const ws = initWs();
  const home = tmp('aik-home-');
  const rep = resolveReport({ cwd: ws, home, env: {}, verb: 'ask' });
  assert.equal(rep.status, 'ok');
  assert.equal(rep.standards_dir, standardsDir());
  assert.ok(fs.existsSync(path.join(rep.standards_dir, 'playbooks', 'knowledge-work', 'playbook.md')));
});
