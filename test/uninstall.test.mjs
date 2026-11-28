// `aik uninstall`: removes what aik put on the machine (rules and Cursor commands that carry the aik marker, the command link, the engine),
// keeps every workspace and its exports, and removes the machine records only with --forget-records. Everything runs under a throwaway
// HOME; the assertions look only at files aik owns or that the test made, never at the whole home.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { ROOT, tmp, write, minimalPath } from './helpers.mjs';
import { planUninstall, applyUninstall } from '../src/uninstall.mjs';

/** A machine with an "installed" engine (a copy of this one under <home>/.aik/engine), its command link, rules, commands and a workspace. */
function machine() {
  const h = tmp('uninstall-');
  const aikHome = path.join(h, '.aik');
  const engine = path.join(aikHome, 'engine');
  fs.mkdirSync(aikHome, { recursive: true });
  for (const p of ['package.json', 'package-lock.json', 'bin', 'src', 'engine', 'global', 'workspace-template', 'docs']) fs.cpSync(path.join(ROOT, p), path.join(engine, p), { recursive: true, filter: (s) => !s.includes('node_modules') });
  const bin = path.join(h, 'bin');
  fs.mkdirSync(bin);
  fs.symlinkSync(path.join(engine, 'bin', 'aik'), path.join(bin, 'aik'));
  const env = { ...process.env, HOME: h, AIK_HOME: aikHome, AIK_BIN_DIR: bin, PATH: minimalPath(bin), SHELL: '/bin/zsh' };
  for (const k of ['AIK_WORKSPACE', 'CODEX_HOME', 'AIK_KNOWLEDGE_DIR']) delete env[k];
  const sh = (args, cwd = h) => spawnSync(process.execPath, args, { encoding: 'utf8', env, cwd });
  const aik = (args, cwd) => sh([path.join(engine, 'bin', 'aik'), ...args], cwd);
  assert.equal(sh([path.join(engine, 'src', 'globalskills.mjs'), 'apply']).status, 0);
  assert.equal(sh([path.join(engine, 'src', 'globalrules.mjs'), 'apply']).status, 0);
  // things that are NOT aik's: they must survive
  write(path.join(h, '.cursor', 'skills', 'aik-mine', 'SKILL.md'), '# my own skill, not from aik\n');
  write(path.join(h, '.cursor', 'rules', 'my-rule.mdc'), 'my rule\n');
  write(path.join(h, '.zshrc'), `export FOO=1\n${'# added by aik installer'}\nexport PATH="${bin}:$PATH"\n`);
  // a workspace with an export and an output, registered on this machine
  const ws = path.join(h, 'team-aik');
  const init = aik(['init', 'team-aik', ws, '--no-git']);
  assert.equal(init.status, 0, init.stdout + init.stderr);
  write(path.join(ws, 'sources', 'exports', 'handover.docx'), 'raw export, precious');
  write(path.join(ws, 'output', 'deck.txt'), 'an output, precious');
  const clone = path.join(aikHome, 'repos', 'team-aik', 'api');
  write(path.join(clone, 'README.md'), '# a clone aik made\n');
  return { h, aikHome, engine, bin, ws, clone, aik, rule: path.join(h, '.cursor', 'rules', 'aik-professional-work.mdc'), skills: path.join(h, '.cursor', 'skills') };
}

const exists = fs.existsSync;

test('without --yes (and no terminal) nothing is removed; --dry-run lists what would go and what stays', () => {
  const m = machine();
  const dry = m.aik(['uninstall', '--dry-run']);
  assert.equal(dry.status, 0, dry.stderr);
  assert.match(dry.stdout, /aik-professional-work\.mdc/);
  assert.match(dry.stdout, /~\/\.cursor\/skills\/aik-ask/);
  assert.ok(dry.stdout.includes(path.join(m.bin, 'aik')), 'names the command link');
  assert.ok(dry.stdout.includes(m.engine));
  assert.ok(dry.stdout.includes(m.ws), 'names the workspace it keeps');
  assert.match(dry.stdout, /nothing was removed/);
  assert.match(dry.stdout, /PATH line is not removed.*\.zshrc/s);
  const asked = m.aik(['uninstall']);
  assert.equal(asked.status, 1);
  assert.match(asked.stderr, /Nothing was removed\. Run `aik uninstall --yes`/);
  for (const f of [m.engine, path.join(m.bin, 'aik'), m.rule, path.join(m.skills, 'aik', 'SKILL.md'), path.join(m.skills, 'aik-ask', 'SKILL.md')]) assert.ok(exists(f), `${f} is still there`);
});

test('uninstall --yes removes the rule, the aik commands, the link and the engine, and keeps the workspace, its exports, and the records', () => {
  const m = machine();
  const r = m.aik(['uninstall', '--yes']);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /Removed \d+ items?\. aik is off this machine; the workspaces and exports listed above were not touched\./);
  assert.ok(!exists(m.engine), 'the engine is gone');
  assert.ok(!exists(path.join(m.bin, 'aik')) && !fs.readdirSync(m.bin).includes('aik'), 'the command link is gone');
  assert.ok(!exists(m.rule), 'the rule file is gone');
  assert.ok(!exists(path.join(m.skills, 'aik')), '/aik is gone');
  assert.ok(!exists(path.join(m.skills, 'aik-ask')), 'the /aik-<verb> commands are gone');
  assert.equal(fs.readFileSync(path.join(m.skills, 'aik-mine', 'SKILL.md'), 'utf8'), '# my own skill, not from aik\n', 'a skill that is not ours stays');
  assert.equal(fs.readFileSync(path.join(m.h, '.cursor', 'rules', 'my-rule.mdc'), 'utf8'), 'my rule\n');
  assert.ok(fs.readFileSync(path.join(m.h, '.zshrc'), 'utf8').includes('# added by aik installer'), 'the shell startup file is not edited');
  // the user's data
  assert.ok(exists(path.join(m.ws, 'aik.config.yaml')), 'the workspace stays');
  assert.equal(fs.readFileSync(path.join(m.ws, 'sources', 'exports', 'handover.docx'), 'utf8'), 'raw export, precious');
  assert.equal(fs.readFileSync(path.join(m.ws, 'output', 'deck.txt'), 'utf8'), 'an output, precious');
  assert.ok(exists(path.join(m.aikHome, 'workspaces.json')), 'the record of workspaces stays by default');
  assert.ok(exists(m.clone), 'the clones aik made stay by default');
  assert.match(r.stdout, /It keeps, unless you pass --forget-records/);
});

test('--forget-records also removes the machine records and the clones, and still never a workspace folder', () => {
  const m = machine();
  const r = m.aik(['uninstall', '--yes', '--forget-records']);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.ok(!exists(path.join(m.aikHome, 'workspaces.json')));
  assert.ok(!exists(path.join(m.aikHome, 'repos')));
  assert.ok(!exists(m.aikHome), 'the empty aik home is removed');
  assert.ok(exists(path.join(m.ws, 'aik.config.yaml')), 'the workspace folder stays');
  assert.equal(fs.readFileSync(path.join(m.ws, 'sources', 'exports', 'handover.docx'), 'utf8'), 'raw export, precious');
});

test('uninstall twice is harmless', () => {
  const m = machine();
  assert.equal(m.aik(['uninstall', '--yes']).status, 0);
  const second = spawnSync(process.execPath, [path.join(ROOT, 'bin', 'aik'), 'uninstall', '--yes'], { encoding: 'utf8', env: { ...process.env, HOME: m.h, AIK_HOME: m.aikHome, AIK_BIN_DIR: m.bin, PATH: minimalPath(m.bin) } });
  assert.equal(second.status, 0, second.stderr);
  assert.ok(exists(path.join(m.ws, 'aik.config.yaml')));
});

test('a folder at the engine path that is not an aik engine is never deleted; nor is anything the plan did not name', () => {
  const m = machine();
  fs.rmSync(m.engine, { recursive: true });
  write(path.join(m.engine, 'notes.txt'), 'somebody else\'s folder');
  const r = spawnSync(process.execPath, [path.join(ROOT, 'bin', 'aik'), 'uninstall', '--yes'], { encoding: 'utf8', env: { ...process.env, HOME: m.h, AIK_HOME: m.aikHome, AIK_BIN_DIR: m.bin, PATH: minimalPath(m.bin) } });
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /exists but is not an aik engine/);
  assert.equal(fs.readFileSync(path.join(m.engine, 'notes.txt'), 'utf8'), "somebody else's folder");
  assert.ok(!exists(m.rule), 'the rule (ours) was removed');
  assert.ok(exists(path.join(m.ws, 'aik.config.yaml')));
  // a command link that points somewhere else is not ours either
  const other = path.join(m.h, 'bin2');
  fs.mkdirSync(other);
  write(path.join(other, 'real-aik'), '#!/bin/sh\n');
  fs.symlinkSync(path.join(other, 'real-aik'), path.join(other, 'aik'));
  const again = spawnSync(process.execPath, [path.join(ROOT, 'bin', 'aik'), 'uninstall', '--yes'], { encoding: 'utf8', env: { ...process.env, HOME: m.h, AIK_HOME: m.aikHome, AIK_BIN_DIR: other, PATH: minimalPath(other) } });
  assert.equal(again.status, 0);
  assert.ok(exists(path.join(other, 'aik')), 'a link to another program stays');
});

test('apply removes exactly the planned paths: Codex block and Cursor rule go, the user\'s own text, an unrelated marked file and a rule that appeared after the plan stay', () => {
  const m = machine();
  const codex = path.join(m.h, 'codex-home');
  fs.mkdirSync(codex);
  write(path.join(codex, 'AGENTS.md'), '# My own Codex instructions\n\nKeep answers short.\n');
  const env = { ...process.env, HOME: m.h, AIK_HOME: m.aikHome, AIK_BIN_DIR: m.bin, PATH: minimalPath(m.bin), CODEX_HOME: codex };
  const sh = (args) => spawnSync(process.execPath, args, { encoding: 'utf8', env });
  assert.equal(sh([path.join(m.engine, 'src', 'globalrules.mjs'), 'apply']).status, 0);
  const agents = path.join(codex, 'AGENTS.md');
  assert.match(fs.readFileSync(agents, 'utf8'), /aik-global-rule:begin/, 'the managed block is in place');
  // an unrelated file in the rules folder that carries the marker, but is not the file aik installs
  const unrelated = path.join(m.h, '.cursor', 'rules', 'someone-elses-rule.mdc');
  write(unrelated, '<!-- aik-global-rule --> this is not aik-professional-work\n');

  const plan = planUninstall({ home: m.aikHome, engineRoot: m.engine, env, userHome: m.h });
  assert.deepEqual(plan.rules.map((r) => r.target).sort(), ['codex', 'cursor']);
  assert.ok(plan.rules.every((r) => r.file.startsWith(m.h)), 'every planned path is inside the throwaway home');

  // after the plan was printed and confirmed, a Claude Code rule of ours appears: it was not in the plan, so apply must leave it
  const claude = path.join(m.h, '.claude', 'rules', 'aik-professional-work.md');
  write(claude, '<!-- aik-global-rule -->\nrule text\n');
  const r = applyUninstall(plan, { home: m.aikHome });

  assert.ok(!exists(m.rule), 'the planned Cursor rule is gone');
  const left = fs.readFileSync(agents, 'utf8');
  assert.doesNotMatch(left, /aik-global-rule/, 'the Codex block is gone');
  assert.match(left, /My own Codex instructions[\s\S]*Keep answers short\./, 'the user\'s own Codex text is untouched');
  assert.ok(exists(unrelated), 'a marked file that is not the aik rule stays');
  assert.ok(exists(claude), 'a file that was not in the plan stays');
  assert.ok(r.removed.includes(m.rule) && r.removed.includes(agents));
  assert.ok(!r.removed.includes(claude) && !r.removed.includes(unrelated));
  assert.ok(exists(path.join(m.skills, 'aik-mine', 'SKILL.md')) && exists(path.join(m.ws, 'aik.config.yaml')));
});

test('uninstall removes aik-owned skills across Claude Code, Codex and Antigravity while keeping foreign skills', () => {
  const m = machine();
  fs.mkdirSync(path.join(m.h, '.claude'), { recursive: true });
  fs.mkdirSync(path.join(m.h, '.codex'), { recursive: true });
  fs.mkdirSync(path.join(m.h, '.gemini'), { recursive: true });
  write(path.join(m.h, '.claude', 'skills', 'aik-custom', 'SKILL.md'), '# custom claude skill\n');
  write(path.join(m.h, '.agents', 'skills', 'aik-custom', 'SKILL.md'), '# custom codex skill\n');
  write(path.join(m.h, '.gemini', 'config', 'skills', 'aik-custom', 'SKILL.md'), '# custom antigravity skill\n');
  const env = { ...process.env, HOME: m.h, AIK_HOME: m.aikHome, AIK_BIN_DIR: m.bin, PATH: minimalPath(m.bin), SHELL: '/bin/zsh' };
  for (const k of ['AIK_WORKSPACE', 'CODEX_HOME', 'AIK_KNOWLEDGE_DIR']) delete env[k];
  assert.equal(spawnSync(process.execPath, [path.join(m.engine, 'src', 'globalskills.mjs'), 'apply'], { encoding: 'utf8', env }).status, 0);
  assert.ok(exists(path.join(m.h, '.claude', 'skills', 'aik-ask', 'SKILL.md')));
  assert.ok(exists(path.join(m.h, '.agents', 'skills', 'aik-ask', 'SKILL.md')));
  assert.ok(exists(path.join(m.h, '.gemini', 'config', 'skills', 'aik-ask', 'SKILL.md')));

  const dry = m.aik(['uninstall', '--dry-run']);
  assert.equal(dry.status, 0, dry.stderr);
  assert.match(dry.stdout, /~\/\.claude\/skills\/aik-ask/);
  assert.match(dry.stdout, /~\/\.agents\/skills\/aik-ask/);
  assert.match(dry.stdout, /~\/\.gemini\/config\/skills\/aik-ask/);

  const res = m.aik(['uninstall', '--yes']);
  assert.equal(res.status, 0, res.stdout + res.stderr);
  assert.ok(!exists(path.join(m.h, '.claude', 'skills', 'aik-ask')));
  assert.ok(!exists(path.join(m.h, '.agents', 'skills', 'aik-ask')));
  assert.ok(!exists(path.join(m.h, '.gemini', 'config', 'skills', 'aik-ask')));
  assert.ok(exists(path.join(m.h, '.claude', 'skills', 'aik-custom', 'SKILL.md')));
  assert.ok(exists(path.join(m.h, '.agents', 'skills', 'aik-custom', 'SKILL.md')));
  assert.ok(exists(path.join(m.h, '.gemini', 'config', 'skills', 'aik-custom', 'SKILL.md')));
});
