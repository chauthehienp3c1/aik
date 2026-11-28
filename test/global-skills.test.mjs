// The machine-wide Cursor skills: /aik (front door and router) and one thin router per verb, all generated from one template.
// Nothing here touches the real ~/.cursor: every install goes into a throwaway skills folder.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { ROOT, tmp, write, readFile } from './helpers.mjs';
import { splitFrontmatter } from '../engine/scripts/lib/frontmatter.mjs';
import { AIK_VERBS } from '../engine/scripts/lib/skill-layout.mjs';
import { SKILL_MARKER } from '../src/home.mjs';
import { skillVerbs, renderRouter, installGlobalSkills, removeGlobalSkills, globalSkillStatus, summarizeRows, installAllGlobalSkills, removeAllGlobalSkills, allGlobalSkillStatus, summarizeAllSkillRows, skillDoctorChecks } from '../src/globalskills.mjs';
import { isAgentMode } from '../src/resolve.mjs';
import { managedFileMap } from '../src/managed.mjs';

const VERBS = skillVerbs();
const fm = (text) => splitFrontmatter(text).data;
const real = (verb) => fm(readFile(path.join(ROOT, 'engine', 'skills', `aik-${verb}`, 'SKILL.md')));
const skills = () => tmp('cursor-skills-');

test('the verb list the engine keeps for clash detection is exactly the verbs it has skills for', () => {
  assert.deepEqual(skillVerbs(), VERBS);
  assert.deepEqual([...AIK_VERBS].sort(), VERBS);
});

test('each router carries its real skill\'s name, description and disable-model-invocation, so discovery text stays accurate', () => {
  for (const verb of VERBS) {
    const text = renderRouter(verb);
    const router = fm(text);
    const source = real(verb);
    assert.equal(router.name, `aik-${verb}`);
    assert.equal(router.name, source.name);
    assert.equal(router.description, source.description, `${verb}: description is carried over unchanged`);
    assert.equal(router['disable-model-invocation'], source['disable-model-invocation'], `${verb}: model invocation setting is carried over`);
    assert.ok(text.includes(SKILL_MARKER), `${verb}: carries the ownership marker`);
    assert.doesNotMatch(text, /\{\{/, `${verb}: no template token left`);
  }
  assert.equal(fm(renderRouter('ask'))['disable-model-invocation'], undefined, 'ask is the one the model may start by itself, as before');
  assert.equal(fm(renderRouter('onboard'))['disable-model-invocation'], true);
});

test('the global skills come from ONE template: stripped of the verb and the carried frontmatter, the routers are identical', () => {
  const body = (verb) => renderRouter(verb).replace(/^---\n[\s\S]*?\n---\n/, '').replace(new RegExp(`aik-${verb}|--verb ${verb}|\`${verb}\`|aik ${verb} \\(router\\)`, 'g'), '<verb>');
  const first = body(VERBS[0]);
  for (const verb of VERBS.slice(1)) assert.equal(body(verb), first, verb);
  assert.ok(fs.existsSync(path.join(ROOT, 'global', 'router.template.md')));
  assert.deepEqual(fs.readdirSync(path.join(ROOT, 'global', 'skills')), ['aik'], 'the only hand-written global skill is the front door');
});

test('a router resolves the workspace, shows one question card with a remember choice, reads the workspace\'s own skill file, and falls back or stops for an older workspace', () => {
  const t = renderRouter('ask');
  // (a) resolve with whatever was typed
  assert.match(t, /AIK_AGENT=1 aik resolve --json --verb ask/);
  assert.match(t, /Until resolve reports `status` `ok`/);
  for (const form of ['@pebble', '@pebble-aik', 'pebble:', '--ws pebble']) assert.ok(t.includes(form), form);
  assert.match(t, /A workspace named that way is not part of the request: take it out\./);
  // only the first word can name a workspace; a git or web address, a Cursor mention and a later @word are the request, untouched (the full rule is asserted in test/live-check.test.mjs)
  assert.match(t, /Only its \*\*first word\*\* can name a workspace/);
  // (b) one card, workspaces plus remember, then aik use
  assert.match(t, /ONE question card/);
  assert.match(t, /Remember it for this folder\?/);
  assert.match(t, /AIK_AGENT=1 aik use <name> --folder <folder>/);
  // (c) the announcement
  assert.match(t, /using_line/);
  // (d) the workspace's own file, workspace as working directory, relative paths
  assert.match(t, /read the file `skill\.file` and follow it exactly/);
  assert.match(t, /working directory for every script/);
  assert.match(t, /relative to the workspace/);
  // (e) older workspace: stop, or follow the old copy and say so; never upgrade for them
  assert.match(t, /`skill\.file` is `null`: say `skill\.message` and stop/);
  assert.match(t, /older layout/);
  assert.match(t, /Never run `aik update` or `aik upgrade`/);
  // (f) one workspace, nothing written elsewhere
  assert.match(t, /One workspace per run/);
  assert.match(t, /Write nothing outside the resolved workspace/);
  assert.match(t, /never mix two teams/i);
  // a hand-over between skills stays in the same workspace
  assert.match(t, /in the same workspace\. Do not resolve again/);
  assert.ok(!/\bsudo\b/.test(t));
});

test('every command a router or the front door tells the agent to run exists, and every flag is one the command takes', () => {
  const help = fs.readFileSync(path.join(ROOT, 'bin', 'aik'), 'utf8');
  const texts = [...VERBS.map((v) => renderRouter(v)), readFile(path.join(ROOT, 'global', 'skills', 'aik', 'SKILL.md'))];
  const known = new Set(['init', 'add', 'list', 'upgrade', 'update', 'doctor', 'status', 'resolve', 'use', 'publish']);
  for (const text of texts) {
    for (const m of text.matchAll(/`aik ([a-z][a-z-]*)/g)) assert.ok(known.has(m[1]), `aik ${m[1]}`);
    for (const m of text.matchAll(/aik resolve[^\n`]*?(--[a-z]+)/g)) assert.ok(['--json', '--verb', '--ws', '--from', '--intent'].includes(m[1]), m[1]);
  }
  for (const flag of ['json', 'from', 'verb', 'intent', 'clear', 'folder']) assert.ok(help.includes(`${flag}: {`), `bin/aik defines --${flag}`);
});

test('the front door maps plain language, lists the seven everyday words, says the commands work from any folder, and still forbids nesting inside another repository', () => {
  const t = readFile(path.join(ROOT, 'global', 'skills', 'aik', 'SKILL.md'));
  const data = fm(t);
  assert.equal(data.name, 'aik');
  assert.ok(data.description.length > 40 && data.description.length <= 1024);
  for (const word of ['add', 'learn', 'ask', 'prepare', 'check', 'handover', 'share']) assert.ok(t.includes(`**${word}**`), word);
  assert.match(t, /resolve --json --intent/);
  assert.match(t, /Never run `aik update`/);
  assert.match(t, /\/aik @pebble ask/);
  assert.match(t, /~\/\.cursor\/skills\/aik-<verb>\/SKILL\.md/);
  assert.match(t, /from any folder/);
  assert.match(t, /Agents Window/);
  assert.match(t, /@pebble.*aik use|aik use/s);
  assert.match(t, /AIK_WORKSPACE/);
  assert.match(t, /AIK_AGENT=1 aik resolve --json/);
  assert.match(t, /Remote and cloud agents do not receive machine-wide skills/);
  assert.match(t, /\.aik\/skills\/<verb>\/SKILL\.md/);
  assert.doesNotMatch(t, /open (that|the|this|the new) folder in Cursor|which folder to open|File > Open Folder|open this exact folder/i, 'it no longer sends people to open the workspace folder');
  // the nesting rule: not inside another git repository, but a repository of its own under a plain umbrella folder is fine
  assert.match(t, /must not be inside another git repository/);
  assert.match(t, /rev-parse --is-inside-work-tree/);
  assert.match(t, /umbrella folder\) is fine/);
  assert.match(t, /Never create a workspace inside another workspace or inside another git repository/);
  assert.match(t, /Never run `aik update` or `aik upgrade` for the person/);
  assert.ok(t.includes(SKILL_MARKER));
});

test('install writes /aik and every router, a second run changes nothing, and a changed template refreshes only files that are ours', () => {
  const dir = skills();
  let rows = installGlobalSkills({ skillsDir: dir });
  assert.deepEqual(rows.map((r) => r.name), ['aik', ...VERBS.map((v) => `aik-${v}`)]);
  assert.ok(rows.every((r) => r.action === 'installed'));
  assert.deepEqual(fs.readdirSync(dir).sort(), ['aik', ...VERBS.map((v) => `aik-${v}`)].sort());
  for (const verb of VERBS) {
    assert.deepEqual(fs.readdirSync(path.join(dir, `aik-${verb}`)), ['SKILL.md'], 'one file per folder, as /aik has always been');
    assert.equal(readFile(path.join(dir, `aik-${verb}`, 'SKILL.md')), renderRouter(verb));
  }
  assert.deepEqual(installGlobalSkills({ skillsDir: dir }).map((r) => r.action), Array(VERBS.length + 1).fill('unchanged'));
  // an older release's router (still ours) is refreshed
  fs.appendFileSync(path.join(dir, 'aik-ask', 'SKILL.md'), '\nstale text from an older release\n');
  rows = installGlobalSkills({ skillsDir: dir });
  assert.deepEqual(rows.filter((r) => r.action !== 'unchanged'), [{ name: 'aik-ask', action: 'updated' }]);
  assert.equal(readFile(path.join(dir, 'aik-ask', 'SKILL.md')), renderRouter('ask'));
  assert.deepEqual(summarizeRows(rows).notes, []);
  assert.match(summarizeRows(rows).line, /updated: \/aik-ask;/);
  assert.match(summarizeRows(rows).line, /already current/);
});

test('install leaves alone what it does not own: another tool\'s aik-<verb>, a folder with extra files, and any other skill; and it removes only its own stale routers', () => {
  const dir = skills();
  write(path.join(dir, 'aik-ask', 'SKILL.md'), '---\nname: aik-ask\n---\nsomeone else\'s skill\n');
  write(path.join(dir, 'aik-own', 'SKILL.md'), `<!-- ${SKILL_MARKER} -->\nours but edited folder`);
  write(path.join(dir, 'aik-own', 'notes.md'), 'a person added a file here, so the folder is theirs\n');
  write(path.join(dir, 'my-skill', 'SKILL.md'), 'unrelated\n');
  write(path.join(dir, 'aik-ghost', 'SKILL.md'), `<!-- ${SKILL_MARKER} -->\na router of ours for a verb this engine no longer has\n`);
  write(path.join(dir, 'aik-notours', 'SKILL.md'), 'someone else, same prefix, no marker\n');
  const rows = installGlobalSkills({ skillsDir: dir });
  const by = Object.fromEntries(rows.map((r) => [r.name, r.action]));
  assert.equal(by['aik-ask'], 'foreign');
  assert.equal(by['aik-own'], 'foreign');
  assert.equal(by['aik-ghost'], 'removed');
  assert.equal(by['aik-brief'], 'installed');
  assert.equal(readFile(path.join(dir, 'aik-ask', 'SKILL.md')), '---\nname: aik-ask\n---\nsomeone else\'s skill\n');
  assert.ok(readFile(path.join(dir, 'aik-own', 'SKILL.md')).includes('ours but edited folder'));
  assert.ok(fs.existsSync(path.join(dir, 'aik-own', 'notes.md')));
  assert.equal(readFile(path.join(dir, 'my-skill', 'SKILL.md')), 'unrelated\n');
  assert.ok(fs.existsSync(path.join(dir, 'aik-notours', 'SKILL.md')), 'no marker, not ours, not removed');
  assert.ok(!fs.existsSync(path.join(dir, 'aik-ghost')));
  const { notes } = summarizeRows(rows);
  assert.equal(notes.length, 2);
  assert.match(notes[0], /aik-ask exists and is not the aik skill, so it was left alone \(\/aik-ask will not be available\)/);
});

test('status reports what is installed, missing or foreign; remove deletes only our own folders', () => {
  const dir = skills();
  assert.equal(globalSkillStatus({ skillsDir: dir }).missing.length, VERBS.length + 1);
  installGlobalSkills({ skillsDir: dir });
  write(path.join(dir, 'aik-check', 'SKILL.md'), 'foreign now\n');
  fs.rmSync(path.join(dir, 'aik-shape'), { recursive: true });
  write(path.join(dir, 'my-skill', 'SKILL.md'), 'unrelated\n');
  const st = globalSkillStatus({ skillsDir: dir });
  assert.deepEqual(st.foreign, ['aik-check']);
  assert.deepEqual(st.missing, ['aik-shape']);
  assert.equal(st.installed.length, VERBS.length - 1);
  const removed = removeGlobalSkills({ skillsDir: dir });
  assert.equal(removed.length, VERBS.length - 1);
  assert.ok(!removed.includes('aik-check'));
  assert.deepEqual(fs.readdirSync(dir).sort(), ['aik-check', 'my-skill']);
});

test('multi-client skills: installs for Claude Code, Codex and Antigravity only when their home exists, skips absent homes, and leaves foreign folders alone', () => {
  const h = tmp('multi-skills-');
  const dirs = {
    cursorDir: path.join(h, '.cursor', 'skills'),
    claudeDir: path.join(h, '.claude', 'skills'),
    codexDir: path.join(h, '.agents', 'skills'),
    codexHomeDir: path.join(h, '.codex'),
    geminiDir: path.join(h, '.gemini', 'config', 'skills'),
  };
  // Initially only Cursor is enabled; Claude Code, Codex and Antigravity homes do not exist
  const first = installAllGlobalSkills(dirs);
  assert.equal(first.find((r) => r.target === 'cursor').enabled, true);
  for (const t of ['claude', 'codex', 'antigravity']) {
    assert.equal(first.find((r) => r.target === t).enabled, false, `${t} skipped when home absent`);
  }
  assert.equal(fs.existsSync(path.join(h, '.claude')), false);
  assert.equal(fs.existsSync(path.join(h, '.agents')), false);
  assert.equal(fs.existsSync(path.join(h, '.gemini')), false);

  // Create homes for Claude Code, Codex and Antigravity, plus a foreign skill in Claude Code
  fs.mkdirSync(path.join(h, '.claude'), { recursive: true });
  fs.mkdirSync(path.join(h, '.codex'), { recursive: true });
  fs.mkdirSync(path.join(h, '.gemini'), { recursive: true });
  write(path.join(dirs.claudeDir, 'aik-ask', 'SKILL.md'), '# someone else\n');

  const second = installAllGlobalSkills(dirs);
  for (const t of ['cursor', 'claude', 'codex', 'antigravity']) {
    assert.equal(second.find((r) => r.target === t).enabled, true, `${t} enabled`);
  }
  assert.ok(fs.existsSync(path.join(dirs.claudeDir, 'aik', 'SKILL.md')));
  assert.ok(fs.existsSync(path.join(dirs.codexDir, 'aik-ask', 'SKILL.md')));
  assert.ok(fs.existsSync(path.join(dirs.geminiDir, 'aik-onboard', 'SKILL.md')));
  assert.equal(readFile(path.join(dirs.claudeDir, 'aik-ask', 'SKILL.md')), '# someone else\n', 'foreign Claude skill untouched');

  const summary = summarizeAllSkillRows(second);
  assert.match(summary.otherLine, /Claude Code/);
  assert.match(summary.otherLine, /Codex installed/);
  assert.match(summary.otherLine, /Antigravity installed/);
  assert.ok(summary.notes.some((n) => n.includes('aik-ask')));

  const st = allGlobalSkillStatus(dirs);
  assert.equal(st.cursor.state, 'installed');
  assert.equal(st.claude.state, 'partial');
  assert.deepEqual(st.claude.foreign, ['aik-ask']);
  assert.equal(st.codex.state, 'installed');
  assert.equal(st.antigravity.state, 'installed');

  const checks = skillDoctorChecks(dirs);
  assert.ok(checks.some((c) => c.level === 'ok' && c.msg.includes('Codex')));
  assert.ok(checks.some((c) => c.level === 'ok' && c.msg.includes('Antigravity')));
  assert.ok(checks.some((c) => c.level === 'warn' && c.msg.includes('Claude Code')));

  // Non-absolute CODEX_HOME (passed as null) is skipped with reason
  const badCodex = installAllGlobalSkills({ ...dirs, codexHomeDir: null }).find((r) => r.target === 'codex');
  assert.equal(badCodex.enabled, false);
  assert.match(badCodex.skipReason, /CODEX_HOME/);

  // Remove cleans only aik-owned skills across all four tools
  const removed = removeAllGlobalSkills(dirs);
  assert.equal(removed.find((r) => r.target === 'codex').removed.length, VERBS.length + 1);
  assert.equal(removed.find((r) => r.target === 'antigravity').removed.length, VERBS.length + 1);
  assert.equal(readFile(path.join(dirs.claudeDir, 'aik-ask', 'SKILL.md')), '# someone else\n', 'foreign Claude skill survives removal');
});

test('isAgentMode detects Cursor, Claude Code, Codex and Antigravity env vars, and workspaces ship CLAUDE.md', () => {
  assert.equal(isAgentMode({}), false);
  assert.equal(isAgentMode({ AIK_AGENT: '1' }), true);
  assert.equal(isAgentMode({ CURSOR_AGENT: '1' }), true);
  assert.equal(isAgentMode({ CLAUDECODE: '1' }), true);
  assert.equal(isAgentMode({ CLAUDE_CODE_ENTRYPOINT: 'cli' }), true);
  assert.equal(isAgentMode({ CODEX_CI: '1' }), true);
  assert.equal(isAgentMode({ CODEX_THREAD_ID: 't-123' }), true);
  assert.equal(isAgentMode({ CODEX_SANDBOX: 'seatbelt' }), true);
  assert.equal(isAgentMode({ ANTIGRAVITY_AGENT: '1' }), true);
  assert.equal(isAgentMode({ GEMINI_CLI: '1' }), true);
  assert.ok(managedFileMap().has('CLAUDE.md'), 'workspace ships engine-managed CLAUDE.md');
});
