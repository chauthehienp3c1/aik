// The machine-wide professional-work rule: install, refresh, ownership, removal and the opt-in targets for four agent tools (Cursor, Claude
// Code, OpenAI Codex, Google Antigravity), --check, and the content contract of the shipped standard (paths resolve, no rule is stated in
// two layers, one severity scale, the corrected samples stay corrected, no tracker is named as the tool).
// Nothing here touches the real ~/.cursor, ~/.claude, ~/.codex or ~/.gemini: every install goes into throwaway folders, and assertions look
// only at what aik itself writes (CI runners put other files, like ~/.local/state/gh, into HOME).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { ROOT, tmp, write, readFile, aik, copyDemo } from './helpers.mjs';
import { RULE_MARKER, codexHome } from '../src/home.mjs';
import {
  renderRule, installGlobalRules, removeGlobalRules, globalRuleStatus, summarizeRuleRows, standardsDir, ruleDoctorChecks, writeAtomic,
  ANTIGRAVITY_FRONTMATTER, CODEX_BEGIN, CODEX_END, CODEX_CREATED, CODEX_MAX_BYTES, TARGETS, findCodexBlock, withCodexBlock,
} from '../src/globalrules.mjs';
import { refreshGlobalRules } from '../src/update.mjs';

const STANDARDS = path.join(ROOT, 'global', 'standards', 'professional-work');
const RULE_SOURCE = path.join(ROOT, 'global', 'rules', 'aik-professional-work.md');
const PLAYBOOKS = path.join(STANDARDS, 'playbooks');
const SAMPLES = path.join(PLAYBOOKS, 'engineering-artifacts', 'samples');

/**
 * A fresh fake home. Each tool's folder exists only when asked for: ~/.claude (`claude`), the Codex home (`codex`), ~/.gemini (`gemini`).
 * Returns the folders and the four rule files.
 */
function fakeHome({ claude = false, codex = false, gemini = false } = {}) {
  const home = tmp('rules-home-');
  const claudeHome = path.join(home, '.claude');
  const codexDir = path.join(home, '.codex');
  const geminiHome = path.join(home, '.gemini');
  if (claude) fs.mkdirSync(claudeHome);
  if (codex) fs.mkdirSync(codexDir);
  if (gemini) fs.mkdirSync(geminiHome);
  const h = { home, cursorDir: path.join(home, '.cursor', 'rules'), claudeDir: path.join(claudeHome, 'rules'), claudeHome, codexDir, geminiHome, geminiDir: path.join(geminiHome, 'config', 'rules') };
  h.files = {
    cursor: path.join(h.cursorDir, 'aik-professional-work.mdc'),
    claude: path.join(h.claudeDir, 'aik-professional-work.md'),
    codex: path.join(codexDir, 'AGENTS.md'),
    antigravity: path.join(h.geminiDir, 'aik-professional-work.md'),
  };
  return h;
}
const opts = (h, extra = {}) => ({ cursorDir: h.cursorDir, claudeDir: h.claudeDir, codexDir: h.codexDir, geminiDir: h.geminiDir, ...extra });
const cursorFile = (h) => h.files.cursor;
const claudeFile = (h) => h.files.claude;
const listFiles = (dir) => (fs.existsSync(dir) ? fs.readdirSync(dir, { recursive: true }).map(String).sort() : []);
const actions = (rows) => rows.map((r) => r.action);

/** Run `fn` with HOME (and CODEX_HOME) pointing at throwaway folders, then restore both. */
function withEnv(env, fn) {
  const saved = { HOME: process.env.HOME, CODEX_HOME: process.env.CODEX_HOME };
  for (const [k, v] of Object.entries(env)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }
  try { return fn(); } finally {
    for (const [k, v] of Object.entries(saved)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }
  }
}

function shippedFiles() {
  const out = [RULE_SOURCE];
  const walk = (dir) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, e.name);
      if (e.isDirectory()) walk(p); else if (e.name.endsWith('.md')) out.push(p);
    }
  };
  walk(STANDARDS);
  return out;
}

// ---- install, refresh, ownership ----------------------------------------------------------------------------------------

test('a fresh install writes the Cursor rule (alwaysApply, marker, real standards path) and skips every tool whose folder is absent', () => {
  const h = fakeHome();
  const rows = installGlobalRules(opts(h));
  assert.deepEqual(rows.map((r) => [r.target, r.action]), [['cursor', 'installed'], ['claude', 'skipped'], ['codex', 'skipped'], ['antigravity', 'skipped']]);
  const text = readFile(cursorFile(h));
  assert.match(text, /^---\ndescription: .+\nalwaysApply: true\n---\n/);
  assert.ok(text.includes(RULE_MARKER));
  assert.doesNotMatch(text, /\{\{/);
  assert.ok(text.includes(path.join(standardsDir(), 'standard.md')));
  for (const dir of [h.claudeHome, h.codexDir, h.geminiHome]) assert.equal(fs.existsSync(dir), false, `aik never creates ${path.basename(dir)}`);
  assert.deepEqual(globalRuleStatus(opts(h)), { cursor: 'current', claude: 'skipped', codex: 'skipped', antigravity: 'skipped' });
});

test('when ~/.claude exists the Claude Code copy is written too: the same text without Cursor frontmatter, so it loads at launch', () => {
  const h = fakeHome({ claude: true });
  const rows = installGlobalRules(opts(h));
  assert.deepEqual(rows.map((r) => [r.target, r.action]), [['cursor', 'installed'], ['claude', 'installed'], ['codex', 'skipped'], ['antigravity', 'skipped']]);
  const claude = readFile(claudeFile(h));
  assert.ok(claude.startsWith('<!-- aik-global-rule'), 'plain Markdown: no frontmatter (and no `paths`, which would make it load only on demand)');
  assert.equal(readFile(cursorFile(h)).replace(/^---\n[\s\S]*?\n---\n/, ''), claude, 'one text, two registrations');
  assert.deepEqual(globalRuleStatus(opts(h)), { cursor: 'current', claude: 'current', codex: 'skipped', antigravity: 'skipped' });
});

test('a second run changes nothing, and a stale file of ours is refreshed atomically with no temp file left behind', () => {
  const h = fakeHome({ claude: true });
  installGlobalRules(opts(h));
  const before = fs.statSync(cursorFile(h)).mtimeMs;
  assert.deepEqual(actions(installGlobalRules(opts(h))), ['unchanged', 'unchanged', 'skipped', 'skipped']);
  assert.equal(fs.statSync(cursorFile(h)).mtimeMs, before, 'unchanged means not rewritten');

  write(cursorFile(h), `${readFile(cursorFile(h))}\nstale edit\n`);
  assert.equal(globalRuleStatus(opts(h)).cursor, 'outdated');
  assert.deepEqual(actions(installGlobalRules(opts(h))), ['updated', 'unchanged', 'skipped', 'skipped']);
  assert.equal(readFile(cursorFile(h)), renderRule('cursor'));
  assert.deepEqual(listFiles(h.cursorDir), ['aik-professional-work.mdc']);
  assert.deepEqual(listFiles(h.claudeDir), ['aik-professional-work.md']);
});

test('a file with that name that is not ours (no marker, or a symlink, or a folder) is left alone and reported, never overwritten', () => {
  const h = fakeHome({ claude: true });
  write(cursorFile(h), 'my own rule, no marker\n');
  const elsewhere = path.join(tmp('rules-elsewhere-'), 'target.md');
  write(elsewhere, `linked file that mentions ${RULE_MARKER}\n`);
  fs.mkdirSync(h.claudeDir, { recursive: true });
  fs.symlinkSync(elsewhere, claudeFile(h));

  const rows = installGlobalRules(opts(h));
  assert.deepEqual(actions(rows), ['foreign', 'foreign', 'skipped', 'skipped']);
  assert.equal(readFile(cursorFile(h)), 'my own rule, no marker\n');
  assert.equal(fs.lstatSync(claudeFile(h)).isSymbolicLink(), true);
  assert.equal(readFile(elsewhere), `linked file that mentions ${RULE_MARKER}\n`, 'the link target was not written through');
  assert.deepEqual(globalRuleStatus(opts(h)), { cursor: 'foreign', claude: 'foreign', codex: 'skipped', antigravity: 'skipped' });
  const { line, notes } = summarizeRuleRows(rows);
  assert.match(line, /Cursor left alone/);
  assert.equal(notes.length, 2);

  fs.rmSync(cursorFile(h));
  fs.mkdirSync(cursorFile(h));
  assert.equal(installGlobalRules(opts(h))[0].action, 'foreign', 'a folder in the way is not ours either');
});

test('removal deletes only the files of ours and leaves foreign files and the folders alone', () => {
  const h = fakeHome({ claude: true });
  installGlobalRules(opts(h));
  write(claudeFile(h), 'now a foreign file\n');
  const rows = removeGlobalRules(opts(h));
  assert.deepEqual(rows.map((r) => [r.target, r.action]), [['cursor', 'removed'], ['claude', 'foreign'], ['codex', 'absent'], ['antigravity', 'absent']]);
  assert.equal(fs.existsSync(cursorFile(h)), false);
  assert.equal(readFile(claudeFile(h)), 'now a foreign file\n');
  assert.deepEqual(actions(removeGlobalRules(opts(h))), ['absent', 'foreign', 'absent', 'absent']);
});

test('a check run writes nothing: dryRun reports what would happen, and `aik update --check` logic never creates a file', () => {
  const h = fakeHome({ claude: true });
  const rows = withEnv({ HOME: h.home, CODEX_HOME: undefined }, () => installGlobalRules(opts(h, { dryRun: true })));
  assert.deepEqual(actions(rows), ['installed', 'installed', 'skipped', 'skipped']);
  assert.deepEqual(listFiles(h.home), ['.claude']);
  withEnv({ HOME: h.home, CODEX_HOME: undefined }, () => {
    assert.equal(summarizeRuleRows(rows, { check: true }).line, 'Cursor would be installed; Claude Code would be installed; Codex skipped (no ~/.codex folder); Antigravity skipped (no ~/.gemini folder)');
  });

  withEnv({ HOME: h.home, CODEX_HOME: undefined }, () => {
    const lines = [];
    refreshGlobalRules(ROOT, (l) => lines.push(l), { check: true });
    assert.match(lines.join('\n'), /would be installed/);
    assert.deepEqual(listFiles(h.home), ['.claude'], 'nothing was created under the home folder');
    refreshGlobalRules(ROOT, (l) => lines.push(l));
    assert.ok(fs.existsSync(path.join(h.home, '.cursor', 'rules', 'aik-professional-work.mdc')));
    assert.ok(fs.existsSync(path.join(h.home, '.claude', 'rules', 'aik-professional-work.md')));
  });
});

// ---- the four targets, one table ----------------------------------------------------------------------------------------

/** Per target: how to make its folder exist, and how to make the installed rule stale. */
const TARGET_SETUP = {
  cursor: { folder: () => {}, stale: (h) => write(h.files.cursor, `${readFile(h.files.cursor)}\nstale edit\n`) },
  claude: { folder: (h) => fs.mkdirSync(h.claudeHome, { recursive: true }), stale: (h) => write(h.files.claude, `${readFile(h.files.claude)}\nstale edit\n`) },
  codex: { folder: (h) => fs.mkdirSync(h.codexDir, { recursive: true }), stale: (h) => write(h.files.codex, readFile(h.files.codex).replace(/\n## /, '\n## STALE ')) },
  antigravity: { folder: (h) => fs.mkdirSync(h.geminiHome, { recursive: true }), stale: (h) => write(h.files.antigravity, `${readFile(h.files.antigravity)}\nstale edit\n`) },
};
const only = (target, h, extra = {}) => installGlobalRules(opts(h, extra)).find((r) => r.target === target);

for (const target of TARGETS) {
  test(`${target}: install, unchanged, update, removal, absent-home skipped, --check writes nothing`, () => {
    const h = fakeHome();
    if (target !== 'cursor') {
      assert.equal(only(target, h).action, 'skipped', 'no folder, no file');
      assert.equal(fs.existsSync(h.files[target]), false);
      assert.equal(globalRuleStatus(opts(h))[target], 'skipped');
    }
    TARGET_SETUP[target].folder(h);
    const dry = only(target, h, { dryRun: true });
    assert.equal(dry.action, 'installed');
    assert.equal(fs.existsSync(h.files[target]), false, '--check wrote nothing');
    assert.equal(globalRuleStatus(opts(h))[target], 'absent');

    assert.equal(only(target, h).action, 'installed');
    assert.equal(globalRuleStatus(opts(h))[target], 'current');
    const text = readFile(h.files[target]);
    assert.ok(text.includes(standardsDir()), 'carries the engine standards path');
    assert.doesNotMatch(text, /\{\{/);

    const mtime = fs.statSync(h.files[target]).mtimeMs;
    assert.equal(only(target, h).action, 'unchanged');
    assert.equal(fs.statSync(h.files[target]).mtimeMs, mtime, 'unchanged means not rewritten');

    TARGET_SETUP[target].stale(h);
    assert.equal(globalRuleStatus(opts(h))[target], 'outdated');
    assert.equal(only(target, h, { dryRun: true }).action, 'updated');
    assert.equal(globalRuleStatus(opts(h))[target], 'outdated', '--check left the stale file');
    assert.equal(only(target, h).action, 'updated');
    assert.equal(globalRuleStatus(opts(h))[target], 'current');
    assert.deepEqual(listFiles(path.dirname(h.files[target])).filter((f) => f.endsWith('.tmp')), [], 'no temp file left');

    assert.equal(removeGlobalRules(opts(h)).find((r) => r.target === target).action, 'removed');
    assert.equal(fs.existsSync(h.files[target]), false, 'a file we created is gone after removal');
    assert.equal(removeGlobalRules(opts(h)).find((r) => r.target === target).action, 'absent');
  });

  test(`${target}: a foreign file or a symlink in the place is never overwritten, written through or removed`, () => {
    const h = fakeHome();
    TARGET_SETUP[target].folder(h);
    fs.mkdirSync(path.dirname(h.files[target]), { recursive: true });
    write(h.files[target], 'my own text, no aik marker\n');
    assert.equal(only(target, h).action, target === 'codex' ? 'installed' : 'foreign');
    if (target === 'codex') assert.ok(readFile(h.files[target]).startsWith('my own text, no aik marker\n'), 'a user file without our block gets the block appended, nothing else changes');
    else assert.equal(readFile(h.files[target]), 'my own text, no aik marker\n');

    fs.rmSync(h.files[target]);
    const elsewhere = path.join(tmp('rules-elsewhere-'), 'target.md');
    write(elsewhere, `linked file that mentions ${RULE_MARKER}\n${CODEX_BEGIN}\n${CODEX_END}\n`);
    fs.symlinkSync(elsewhere, h.files[target]);
    assert.equal(only(target, h).action, 'foreign');
    assert.equal(globalRuleStatus(opts(h))[target], 'foreign');
    assert.equal(removeGlobalRules(opts(h)).find((r) => r.target === target).action, 'foreign');
    assert.equal(fs.lstatSync(h.files[target]).isSymbolicLink(), true);
    assert.equal(readFile(elsewhere), `linked file that mentions ${RULE_MARKER}\n${CODEX_BEGIN}\n${CODEX_END}\n`, 'the link target was not written through');
  });

  test(`${target}: the rendered text names a standards folder whose files exist`, () => {
    const text = renderRule(target);
    const dir = standardsDir();
    assert.ok(fs.existsSync(path.join(dir, 'standard.md')));
    const cited = [...text.matchAll(/`(\/[^`]+\.md)`/g)].map((m) => m[1]);
    assert.equal(cited.length, 6, 'six read orders');
    for (const p of cited) { assert.ok(p.startsWith(dir), p); assert.ok(fs.existsSync(p), `${p} exists`); }
    assert.ok(text.includes(RULE_MARKER));
    assert.doesNotMatch(text, /\{\{/);
  });
}

// ---- Antigravity --------------------------------------------------------------------------------------------------------

test('antigravity: the file sits flat in ~/.gemini/config/rules and starts with valid always_on frontmatter (a missing trigger would silently discard it)', () => {
  const h = fakeHome({ gemini: true });
  assert.equal(fs.existsSync(h.geminiDir), false, 'config/rules is created inside an existing ~/.gemini');
  assert.equal(only('antigravity', h).action, 'installed');
  assert.equal(path.dirname(h.files.antigravity), path.join(h.geminiHome, 'config', 'rules'), 'one level deep, flat');
  const text = readFile(h.files.antigravity);
  assert.equal(text.startsWith(ANTIGRAVITY_FRONTMATTER), true);
  const m = text.match(/^---\n([\s\S]*?)\n---\n/);
  assert.ok(m, 'frontmatter is the first thing in the file');
  const lines = m[1].split('\n');
  assert.equal(lines[0], 'trigger: always_on');
  assert.ok(['always_on', 'model_decision', 'glob', 'manual'].includes(lines[0].split(': ')[1]), 'a trigger Antigravity accepts');
  assert.match(lines[1], /^description: ".+"$/);
  assert.equal(lines.length, 2);
  assert.ok(lines[1].slice('description: "'.length, -1).indexOf('"') === -1, 'the quoted description has no inner quote');
  assert.equal(text.slice(m[0].length), renderRule('claude'), 'the same body as every other target');
});

test('antigravity: nothing else under ~/.gemini is touched, and removal leaves the folders', () => {
  const h = fakeHome({ gemini: true });
  write(path.join(h.geminiHome, 'GEMINI.md'), 'my gemini notes\n');
  write(path.join(h.geminiDir, 'mine.md'), '---\ntrigger: manual\n---\nmine\n');
  installGlobalRules(opts(h));
  removeGlobalRules(opts(h));
  assert.deepEqual(listFiles(h.geminiHome), ['GEMINI.md', 'config', path.join('config', 'rules'), path.join('config', 'rules', 'mine.md')]);
  assert.equal(readFile(path.join(h.geminiHome, 'GEMINI.md')), 'my gemini notes\n');
});

// ---- Codex: a managed block in the user's own AGENTS.md -------------------------------------------------------------------

const USER_BEFORE = '# My Codex rules\n\n- Always run `npm test`.\n- Prefer pnpm.\n';
const USER_AFTER = '\n## Later section\n\nTabs\tkept, trailing spaces   \nand no final newline';

test('codex: the block is appended after the user text, refreshed in place, and removal restores the user text byte for byte', () => {
  const h = fakeHome({ codex: true });
  write(h.files.codex, USER_BEFORE);
  assert.equal(only('codex', h).action, 'installed');
  const installed = readFile(h.files.codex);
  assert.ok(installed.startsWith(`${USER_BEFORE}\n${CODEX_BEGIN}\n`), 'user text first, one blank line, then the block');
  assert.ok(installed.endsWith(`${CODEX_END}\n`));
  assert.equal(installed, `${USER_BEFORE}\n${renderRule('codex')}`);
  assert.equal(installed.split(CODEX_BEGIN).length, 2);
  assert.equal(installed.split(CODEX_END).length, 2);
  assert.equal(only('codex', h).action, 'unchanged');

  // the user adds text around the block; a stale block is refreshed and only the block changes
  const stale = `${USER_BEFORE}\n${CODEX_BEGIN}\nold rule text\n${CODEX_END}\n${USER_AFTER}`;
  write(h.files.codex, stale);
  assert.equal(globalRuleStatus(opts(h)).codex, 'outdated');
  assert.equal(only('codex', h).action, 'updated');
  const updated = readFile(h.files.codex);
  assert.equal(updated, `${USER_BEFORE}\n${renderRule('codex')}${USER_AFTER}`, 'text before and after the block is byte for byte what the user wrote');
  assert.equal(only('codex', h).action, 'unchanged');

  const rows = removeGlobalRules(opts(h));
  assert.equal(rows.find((r) => r.target === 'codex').action, 'removed');
  assert.equal(readFile(h.files.codex), `${USER_BEFORE}\n${USER_AFTER}`, 'only the block is gone');
});

test('codex: install then remove on a user file that ends in a newline gives back the original bytes; with no final newline only a newline is added', () => {
  const h = fakeHome({ codex: true });
  write(h.files.codex, USER_BEFORE);
  installGlobalRules(opts(h));
  removeGlobalRules(opts(h));
  assert.equal(readFile(h.files.codex), USER_BEFORE, 'exact round trip');

  write(h.files.codex, 'no newline at the end');
  installGlobalRules(opts(h));
  assert.ok(readFile(h.files.codex).startsWith('no newline at the end\n\n'));
  removeGlobalRules(opts(h));
  assert.equal(readFile(h.files.codex), 'no newline at the end\n');
});

test('codex: AGENTS.md is created inside an existing Codex home when absent, and deleted on removal only when nothing else remains', () => {
  const h = fakeHome({ codex: true });
  assert.equal(only('codex', h).action, 'installed');
  assert.equal(readFile(h.files.codex), renderRule('codex').replace('\n', `\n${CODEX_CREATED}\n`), 'a file we created holds just the block, marked as created by aik');
  assert.deepEqual(listFiles(h.codexDir), ['AGENTS.md']);
  assert.equal(removeGlobalRules(opts(h)).find((r) => r.target === 'codex').action, 'removed');
  assert.deepEqual(listFiles(h.codexDir), [], 'the file went with the block');

  write(h.files.codex, 'x\n');
  installGlobalRules(opts(h));
  removeGlobalRules(opts(h));
  assert.equal(readFile(h.files.codex), 'x\n', 'the user text stays, so the file stays');
  assert.equal(removeGlobalRules(opts(h)).find((r) => r.target === 'codex').action, 'absent', 'no block, nothing to remove');
});

test('codex: bytes outside the block survive install, update and remove exactly (non-UTF-8, BOM, CRLF, no final newline)', () => {
  const E9 = Buffer.from([0xe9]);
  const cases = {
    'non-UTF-8 byte before and after': [Buffer.concat([Buffer.from('caf'), E9, Buffer.from('\n')]), Buffer.concat([Buffer.from('\nna'), E9, Buffer.from('ve \xFF\xFE tail')])],
    'UTF-8 BOM first': [Buffer.from('\xEF\xBB\xBF# Notes\n\nplain\n', 'latin1'), Buffer.from('\nafter\n')],
    'CRLF throughout': [Buffer.from('one\r\ntwo\r\n'), Buffer.from('\r\nthree\r\nfour\r\n')],
    'no final newline after the block': [Buffer.from('before\n'), Buffer.from('\nlast line, no newline')],
  };
  for (const [name, [before, after]] of Object.entries(cases)) {
    const h = fakeHome({ codex: true });
    // 1. install: the original bytes are a prefix
    fs.writeFileSync(h.files.codex, before);
    assert.equal(only('codex', h).action, 'installed', name);
    let bytes = fs.readFileSync(h.files.codex);
    assert.ok(bytes.subarray(0, before.length).equals(before), `${name}: install keeps the file's bytes in front of the block`);
    // 2. the user adds a stale block with text around it; update changes only the block
    const eol = /\r\n/.test(before.toString('latin1')) ? '\r\n' : '\n';
    const stale = Buffer.concat([before, Buffer.from(`${eol}${CODEX_BEGIN}${eol}old${eol}${CODEX_END}${eol}`), after]);
    fs.writeFileSync(h.files.codex, stale);
    assert.equal(only('codex', h).action, 'updated', name);
    bytes = fs.readFileSync(h.files.codex);
    const start = before.length + eol.length;
    assert.ok(bytes.subarray(0, start).equals(stale.subarray(0, start)), `${name}: bytes before the block are identical after update`);
    assert.ok(bytes.subarray(bytes.length - after.length).equals(after), `${name}: bytes after the block are identical after update`);
    assert.equal(only('codex', h).action, 'unchanged', name);
    // 3. remove: before and after come back exactly, with the blank line that separated them
    assert.equal(removeGlobalRules(opts(h)).find((r) => r.target === 'codex').action, 'removed', name);
    bytes = fs.readFileSync(h.files.codex);
    assert.ok(bytes.equals(Buffer.concat([before, Buffer.from(eol), after])), `${name}: remove restores the bytes around the block`);
  }
  // the exact round trip when the text ends in a newline, for a non-UTF-8 file
  const h = fakeHome({ codex: true });
  const original = Buffer.concat([Buffer.from('latin1 caf'), E9, Buffer.from('\n')]);
  fs.writeFileSync(h.files.codex, original);
  installGlobalRules(opts(h));
  removeGlobalRules(opts(h));
  assert.ok(fs.readFileSync(h.files.codex).equals(original));
});

test('codex: the block follows the file\'s dominant line ending, and a BOM-only or empty file gets the block directly', () => {
  const h = fakeHome({ codex: true });
  fs.writeFileSync(h.files.codex, 'a\r\nb\r\n');
  installGlobalRules(opts(h));
  const crlf = readFile(h.files.codex);
  assert.equal(crlf.replace(/\r\n/g, '').includes('\n'), false, 'every line ends in CRLF');
  assert.ok(crlf.includes(`${CODEX_BEGIN}\r\n`) && crlf.includes(`${CODEX_END}\r\n`));
  assert.equal(only('codex', h).action, 'unchanged');
  removeGlobalRules(opts(h));
  assert.equal(readFile(h.files.codex), 'a\r\nb\r\n');

  fs.writeFileSync(h.files.codex, 'a\nb\r\nc\n');
  installGlobalRules(opts(h));
  assert.equal(/\r\n/.test(readFile(h.files.codex).slice('a\nb\r\nc\n'.length)), false, 'mostly LF, so the block is LF');

  fs.writeFileSync(h.files.codex, '\xEF\xBB\xBF', 'latin1');
  installGlobalRules(opts(h));
  assert.ok(fs.readFileSync(h.files.codex).subarray(0, 3).equals(Buffer.from([0xef, 0xbb, 0xbf])));
  assert.ok(fs.readFileSync(h.files.codex).subarray(3, 3 + CODEX_BEGIN.length).toString() === CODEX_BEGIN);
});

test('codex: only a file aik created is deleted on removal; an existing empty AGENTS.md stays; a marker-free edit helper refuses a malformed file', () => {
  const h = fakeHome({ codex: true });
  fs.writeFileSync(h.files.codex, '');
  installGlobalRules(opts(h));
  removeGlobalRules(opts(h));
  assert.equal(fs.existsSync(h.files.codex), true, 'it existed before install, so it stays');
  assert.equal(readFile(h.files.codex), '');

  fs.rmSync(h.files.codex);
  installGlobalRules(opts(h));
  assert.ok(readFile(h.files.codex).includes(CODEX_CREATED));
  installGlobalRules(opts(h));
  write(h.files.codex, readFile(h.files.codex).replace('\n## ', '\n## STALE '));
  installGlobalRules(opts(h));
  assert.ok(readFile(h.files.codex).includes(CODEX_CREATED), 'the created mark survives a refresh');
  removeGlobalRules(opts(h));
  assert.equal(fs.existsSync(h.files.codex), false);

  assert.throws(() => withCodexBlock(Buffer.from(`${CODEX_BEGIN}\nnever closed\n`), renderRule('codex')), /malformed/);
  assert.equal(findCodexBlock(Buffer.from(`${CODEX_BEGIN}\nnever closed\n`)).kind, 'malformed');
});

test('codex: the block says aik update rewrites the block, not the file, and the other targets keep their wording', () => {
  assert.match(renderRule('codex'), /`aik update` rewrites this block; anything typed between the markers is replaced/);
  assert.doesNotMatch(renderRule('codex'), /rewrites this file/);
  for (const t of ['cursor', 'claude', 'antigravity']) assert.match(renderRule(t), /`aik update` rewrites this file/);
});

test('codex: a file that would pass 24 KiB with the block is not written, in install, --check, status, summary and doctor; exactly 24 KiB is', () => {
  const blockBytes = Buffer.byteLength(renderRule('codex'));
  const userBytes = (total) => `${'a'.repeat(total - 2 - blockBytes)}\n`; // user text + one blank line + block = total
  const h = fakeHome({ codex: true });
  write(h.files.codex, userBytes(CODEX_MAX_BYTES));
  assert.equal(only('codex', h, { dryRun: true }).action, 'installed');
  assert.equal(only('codex', h).action, 'installed');
  assert.equal(fs.statSync(h.files.codex).size, CODEX_MAX_BYTES, 'exactly at the limit is allowed');
  assert.equal(globalRuleStatus(opts(h)).codex, 'current');

  const over = userBytes(CODEX_MAX_BYTES + 1);
  write(h.files.codex, over);
  for (const dryRun of [true, false]) {
    const rows = installGlobalRules(opts(h, { dryRun }));
    const codex = rows.find((r) => r.target === 'codex');
    assert.equal(codex.action, 'too-large');
    assert.match(codex.reason, /would be 24577 bytes with the aik block, over the 24 KiB limit .*32 KiB combined/);
    const { line, notes, written } = summarizeRuleRows(rows, { check: dryRun });
    assert.match(line, /Codex left alone \(AGENTS\.md would pass 24 KiB\)/);
    assert.ok(notes.some((n) => /over the 24 KiB limit/.test(n)));
    assert.equal(written.some((w) => /AGENTS\.md/.test(w)), false);
  }
  assert.equal(readFile(h.files.codex), over, 'nothing was written');
  assert.equal(globalRuleStatus(opts(h)).codex, 'too-large');
  assert.ok(ruleDoctorChecks(opts(h)).some((c) => c.level === 'warn' && /past 24 KiB/.test(c.msg)));
  assert.equal(removeGlobalRules(opts(h)).find((r) => r.target === 'codex').action, 'absent', 'nothing of ours to remove');
});

test('codex: a hard-linked AGENTS.md is foreign (a rewrite would silently unlink it), and an unreadable AGENTS.override.md still means no write, with its own reason', () => {
  const h = fakeHome({ codex: true });
  const other = path.join(h.home, 'other-name.md');
  write(other, 'shared text\n');
  fs.linkSync(other, h.files.codex);
  const codex = installGlobalRules(opts(h)).find((r) => r.target === 'codex');
  assert.equal(codex.action, 'foreign');
  assert.match(codex.reason, /hard link/);
  assert.equal(readFile(other), 'shared text\n');
  assert.equal(removeGlobalRules(opts(h)).find((r) => r.target === 'codex').action, 'foreign');
  assert.equal(globalRuleStatus(opts(h)).codex, 'foreign');

  fs.rmSync(h.files.codex);
  fs.rmSync(other);
  const loop = path.join(h.codexDir, 'AGENTS.override.md');
  fs.symlinkSync(loop, loop); // ELOOP: neither empty nor readable
  const rows = installGlobalRules(opts(h));
  const over = rows.find((r) => r.target === 'codex');
  assert.equal(over.action, 'overridden');
  assert.match(over.reason, /cannot be read/);
  assert.equal(fs.existsSync(h.files.codex), false, 'no write');
  assert.match(summarizeRuleRows(rows).notes.join('\n'), /AGENTS\.override\.md exists but cannot be read/);
});

test('codex: a skipped row never names ~/AGENTS.md, its label comes from the codexDir given, and a git repository above it is noted', () => {
  const h = fakeHome();
  const missing = path.join(h.home, 'some', 'codex-home');
  withEnv({ HOME: h.home, CODEX_HOME: tmp('rules-other-codex-') }, () => {
    const rows = installGlobalRules(opts(h, { codexDir: missing }));
    const codex = rows.find((r) => r.target === 'codex');
    assert.equal(codex.action, 'skipped');
    assert.equal(codex.file, path.join(missing, 'AGENTS.md'));
    assert.match(summarizeRuleRows(rows).line, /Codex skipped \(no ~\/some\/codex-home folder\)/, 'the label follows the folder given, not CODEX_HOME');
    const relative = installGlobalRules(opts(h, { codexDir: null })).find((r) => r.target === 'codex');
    assert.equal(relative.file, undefined);
    assert.notEqual(relative.file, path.join(h.home, 'AGENTS.md'));
    assert.match(summarizeRuleRows([relative]).line, /Codex skipped \(CODEX_HOME is not an absolute path, so it is ignored\)/);
  });

  const g = fakeHome({ codex: true });
  assert.equal(installGlobalRules(opts(g)).find((r) => r.target === 'codex').gitRoot, undefined);
  fs.mkdirSync(path.join(g.home, '.git'));
  const rows = installGlobalRules(opts(g, { dryRun: true }));
  assert.equal(rows.find((r) => r.target === 'codex').gitRoot, g.home);
  assert.match(summarizeRuleRows(rows).notes.join('\n'), /is inside the git repository at .*, so the aik block may be committed with it/);
});

test('codex: the file mode of the user AGENTS.md survives a refresh', { skip: process.platform === 'win32' }, () => {
  const h = fakeHome({ codex: true });
  write(h.files.codex, USER_BEFORE);
  fs.chmodSync(h.files.codex, 0o640);
  installGlobalRules(opts(h));
  assert.equal(fs.statSync(h.files.codex).mode & 0o777, 0o640);
});

test('codex: a non-empty AGENTS.override.md wins in Codex, so aik writes nothing, reports `overridden` and doctor warns; an empty one does not block', () => {
  const h = fakeHome({ codex: true });
  const override = path.join(h.codexDir, 'AGENTS.override.md');
  write(override, 'temporary global override\n');
  write(h.files.codex, USER_BEFORE);
  const rows = installGlobalRules(opts(h));
  const codex = rows.find((r) => r.target === 'codex');
  assert.equal(codex.action, 'overridden');
  assert.equal(readFile(h.files.codex), USER_BEFORE, 'AGENTS.md untouched');
  assert.equal(readFile(override), 'temporary global override\n');
  assert.equal(globalRuleStatus(opts(h)).codex, 'overridden');
  const { line, notes, written } = summarizeRuleRows(rows);
  assert.match(line, /Codex overridden/);
  assert.match(notes.join('\n'), /AGENTS\.override\.md exists and is not empty, so Codex ignores/);
  assert.equal(written.some((w) => /AGENTS\.md/.test(w)), false);
  const warn = ruleDoctorChecks(opts(h)).filter((c) => c.level === 'warn' && /AGENTS\.override\.md/.test(c.msg));
  assert.equal(warn.length, 1);
  assert.equal(installGlobalRules(opts(h, { dryRun: true })).find((r) => r.target === 'codex').action, 'overridden');

  // an absent AGENTS.md is not created either
  fs.rmSync(h.files.codex);
  assert.equal(only('codex', h).action, 'overridden');
  assert.equal(fs.existsSync(h.files.codex), false);

  // removal still takes our block out of AGENTS.md, so a leftover block does not linger behind an override
  write(h.files.codex, `${USER_BEFORE}\n${renderRule('codex')}`);
  assert.equal(removeGlobalRules(opts(h)).find((r) => r.target === 'codex').action, 'removed');
  assert.equal(readFile(h.files.codex), USER_BEFORE);

  // an empty override file is skipped by Codex, so aik writes
  write(override, '');
  assert.equal(only('codex', h).action, 'installed');
});

test('codex: an unterminated, repeated, nested, reversed or inline marker is treated as not ours: refused, reported, never edited', () => {
  const BODY = 'rule text\n';
  const cases = {
    unterminated: `${USER_BEFORE}${CODEX_BEGIN}\n${BODY}`,
    'end only': `${USER_BEFORE}${BODY}${CODEX_END}\n`,
    duplicated: `${CODEX_BEGIN}\n${BODY}${CODEX_END}\n${CODEX_BEGIN}\n${BODY}${CODEX_END}\n`,
    nested: `${CODEX_BEGIN}\n${CODEX_BEGIN}\n${BODY}${CODEX_END}\n${CODEX_END}\n`,
    reversed: `${CODEX_END}\n${BODY}${CODEX_BEGIN}\n`,
    inline: `Quoting ${CODEX_BEGIN} in a sentence\n`,
  };
  for (const [name, content] of Object.entries(cases)) {
    const h = fakeHome({ codex: true });
    write(h.files.codex, content);
    const rows = installGlobalRules(opts(h));
    const codex = rows.find((r) => r.target === 'codex');
    assert.equal(codex.action, 'foreign', name);
    assert.equal(readFile(h.files.codex), content, `${name}: bytes unchanged`);
    assert.equal(globalRuleStatus(opts(h)).codex, 'foreign', name);
    assert.equal(removeGlobalRules(opts(h)).find((r) => r.target === 'codex').action, 'foreign', name);
    assert.equal(readFile(h.files.codex), content, `${name}: removal left it too`);
    const { notes, line } = summarizeRuleRows(rows);
    assert.match(line, /Codex left alone/, name);
    assert.match(notes.join('\n'), /marker that is unterminated, repeated, nested or not alone on its line, so it was left alone/, name);
    assert.ok(ruleDoctorChecks(opts(h)).some((c) => c.level === 'warn' && /Codex/.test(c.msg)), `${name}: doctor warns`);
  }
});

test('codex: CODEX_HOME is honoured over ~/.codex, and a relative CODEX_HOME is ignored (nothing written)', () => {
  const home = tmp('rules-codexhome-home-');
  fs.mkdirSync(path.join(home, '.codex'));
  const elsewhere = tmp('rules-codex-elsewhere-');
  withEnv({ HOME: home, CODEX_HOME: elsewhere }, () => {
    assert.equal(codexHome(), elsewhere);
    const rows = installGlobalRules({ cursorDir: path.join(home, '.cursor', 'rules'), claudeDir: path.join(home, '.claude', 'rules'), geminiDir: path.join(home, '.gemini', 'config', 'rules') });
    assert.equal(rows.find((r) => r.target === 'codex').file, path.join(elsewhere, 'AGENTS.md'));
    assert.equal(rows.find((r) => r.target === 'codex').action, 'installed');
    assert.ok(fs.existsSync(path.join(elsewhere, 'AGENTS.md')));
    assert.equal(fs.existsSync(path.join(home, '.codex', 'AGENTS.md')), false, '~/.codex is not used while CODEX_HOME is set');
    assert.match(summarizeRuleRows(rows).line, /Codex installed/);
  });
  withEnv({ HOME: home, CODEX_HOME: undefined }, () => {
    assert.equal(codexHome(), path.join(home, '.codex'));
    assert.equal(installGlobalRules({ dryRun: true, cursorDir: path.join(home, '.cursor', 'rules'), claudeDir: path.join(home, '.claude', 'rules'), geminiDir: path.join(home, '.gemini', 'config', 'rules') }).find((r) => r.target === 'codex').file, path.join(home, '.codex', 'AGENTS.md'));
  });
  const cwd = process.cwd();
  withEnv({ HOME: home, CODEX_HOME: 'relative/codex' }, () => {
    assert.equal(codexHome(), null);
    const rows = installGlobalRules({ cursorDir: path.join(home, '.cursor', 'rules'), claudeDir: path.join(home, '.claude', 'rules'), geminiDir: path.join(home, '.gemini', 'config', 'rules') });
    assert.equal(rows.find((r) => r.target === 'codex').action, 'skipped');
    assert.equal(fs.existsSync(path.join(cwd, 'relative')), false);
  });
});

// ---- init, doctor and install.sh over the four targets ---------------------------------------------------------------------

test('install.sh applies the rule, pre-checks ownership and words step 4 as install / refresh / leave alone, for all four tools', () => {
  const sh = readFile(path.join(ROOT, 'install.sh'));
  assert.match(sh, /node "\$ENGINE\/src\/globalrules\.mjs" apply/);
  assert.match(sh, /rule_state\(\) \{/);
  assert.match(sh, /RULE_CURSOR_STATE="\$\(rule_state /);
  assert.match(sh, /4\. refresh the always-applied rule/);
  assert.match(sh, /4\. install the always-applied rule/);
  assert.match(sh, /4\. leave alone/);
  assert.match(sh, /\[ ! -L "\$1" \]/, 'a symlink is never ours');
  assert.match(sh, /ENGINE_ONLY/);
  assert.match(sh, /RULE_GEMINI_STATE="\$\(rule_state "\$HOME\/\.gemini\/config\/rules\/aik-professional-work\.md"\)"/);
  assert.match(sh, /codex_rule_state\(\) \{/);
  assert.match(sh, /CODEX_DIR="\$CODEX_HOME"/, 'CODEX_HOME is honoured');
  assert.match(sh, /and refresh it for Codex/);
  assert.match(sh, /and install it for Codex/);
  assert.match(sh, /and leave alone for Codex/);
  assert.match(sh, /and refresh it for Antigravity/);
  assert.match(sh, /and install it for Antigravity/);
  assert.match(sh, /and leave alone for Antigravity/);
  assert.match(sh, /AGENTS\.override\.md/);
  assert.ok(sh.includes(CODEX_BEGIN) && sh.includes(CODEX_END), 'install.sh matches the exported Codex markers exactly');
  assert.ok(sh.includes(RULE_MARKER), 'install.sh matches the rule marker exactly');
  assert.match(sh, /toolarge\) say .*24 KiB/);
  assert.match(sh, /badhome\) say .*CODEX_HOME is not an absolute path/);
  assert.doesNotMatch(sh, /no \$_h folder/, 'the skipped clause holds the whole per-target text');
});

test('`aik init` from a clone installs nothing and says why; from the installed engine it installs and prints the written paths', () => {
  const home = tmp('rules-init-');
  for (const d of ['.claude', '.codex', '.gemini']) fs.mkdirSync(path.join(home, d));
  const ws = path.join(tmp('rules-ws-'), 'wire-aik');
  const init = aik(['init', 'wire-aik', ws, '--team', 'Wire', '--no-git'], { env: { HOME: home } });
  assert.equal(init.status, 0, init.stderr + init.stdout);
  assert.match(init.stdout, /Professional-work rule: not installed, because this aik is not the engine in the aik home .*aik update/);
  assert.match(init.stdout, /Cursor commands.*not installed.*not the engine in the aik home/);
  // other tools may write under HOME while init runs (CI runners have `gh`, which creates ~/.local/state/gh/device-id): look only for what aik would write
  assert.deepEqual(listFiles(home).filter((f) => /^\.cursor|aik-professional-work|^\.claude[\\/]rules|AGENTS\.md|^\.gemini[\\/]/.test(f)), [], 'no rule file and no rules folder were written');
  assert.equal(fs.existsSync(path.join(home, '.cursor')), false);

  // the installed-engine branch: <aik home>/engine holds the engine files the rule needs
  const aikHome = tmp('rules-aikhome-');
  const engine = path.join(aikHome, 'engine');
  fs.cpSync(path.join(ROOT, 'global'), path.join(engine, 'global'), { recursive: true });
  withEnv({ HOME: home, CODEX_HOME: undefined }, () => {
    const lines = [];
    refreshGlobalRules(engine, (l) => lines.push(l), { requireInstalled: true, home: aikHome });
    const out = lines.join('\n');
    assert.match(out, /Professional-work rule \(always applied, from any folder\): Cursor installed; Claude Code installed; Codex installed; Antigravity installed/);
    assert.match(out, /wrote ~\/\.cursor\/rules\/aik-professional-work\.mdc/);
    assert.match(out, /wrote ~\/\.claude\/rules\/aik-professional-work\.md/);
    assert.match(out, /wrote ~\/\.codex\/AGENTS\.md/);
    assert.match(out, /wrote ~\/\.gemini\/config\/rules\/aik-professional-work\.md/);
    assert.ok(fs.existsSync(path.join(home, '.cursor', 'rules', 'aik-professional-work.mdc')));
    assert.ok(fs.existsSync(path.join(home, '.claude', 'rules', 'aik-professional-work.md')));
    assert.ok(readFile(path.join(home, '.codex', 'AGENTS.md')).includes(CODEX_BEGIN));
    assert.ok(fs.existsSync(path.join(home, '.gemini', 'config', 'rules', 'aik-professional-work.md')));
    const again = [];
    refreshGlobalRules(engine, (l) => again.push(l), { requireInstalled: true, home: aikHome });
    assert.match(again.join('\n'), /Cursor already current; Claude Code already current; Codex already current; Antigravity already current/);
    assert.doesNotMatch(again.join('\n'), /wrote/);
  });
});

test('`aik doctor` reports one row per tool for the professional-work rule, read-order paths, and multi-workspace folders', () => {
  const demo = copyDemo();
  const bare = tmp('rules-bare-');
  const missing = aik(['doctor', demo, '--skip-tools'], { env: { HOME: bare } });
  assert.match(missing.stdout, /professional-work rule is not installed for Cursor/);

  const h = fakeHome({ claude: true });
  installGlobalRules(opts(h));
  const ok = aik(['doctor', demo, '--skip-tools'], { env: { HOME: h.home } });
  assert.match(ok.stdout, /professional-work rule is current for Cursor/);
  assert.match(ok.stdout, /professional-work rule is current for Claude Code/);
  assert.match(ok.stdout, /professional-work rule is skipped.*Codex/);

  const cursorOnly = fakeHome();
  installGlobalRules(opts(cursorOnly));
  write(cursorFile(cursorOnly), readFile(cursorFile(cursorOnly)).replace('practitioner', 'PRACTITIONER'));
  const outdated = aik(['doctor', demo, '--skip-tools'], { env: { HOME: cursorOnly.home } });
  assert.match(outdated.stdout, /professional-work rule is out of date for Cursor/);

  const foreignHome = tmp('rules-foreign-');
  fs.mkdirSync(path.join(foreignHome, '.cursor', 'rules'), { recursive: true });
  write(path.join(foreignHome, '.cursor', 'rules', 'aik-professional-work.mdc'), 'foreign rule without marker');
  const foreignRun = aik(['doctor', demo, '--skip-tools'], { env: { HOME: foreignHome } });
  assert.match(foreignRun.stdout, /not the aik one, so it was left alone/);

  const all = fakeHome({ claude: true, codex: true, gemini: true });
  installGlobalRules(opts(all));
  const full = aik(['doctor', demo, '--skip-tools'], { env: { HOME: all.home } });
  assert.match(full.stdout, /professional-work rule is current for Antigravity/);
  write(path.join(all.codexDir, 'AGENTS.override.md'), 'override\n');
  const overridden = aik(['doctor', demo, '--skip-tools'], { env: { HOME: all.home } });
  assert.match(overridden.stdout, /AGENTS\.override\.md in the Codex home makes Codex ignore AGENTS\.md/);

  const levels = ruleDoctorChecks(opts(h)).map((c) => c.level);
  assert.ok(levels.includes('ok'));
  assert.ok(levels.includes('info'));

  const brokenEngine = tmp('rules-broken-engine-');
  const checks = ruleDoctorChecks(opts(h, { engineRoot: brokenEngine }));
  assert.equal(checks.length, 1);
  assert.equal(checks[0].level, 'warn');
  assert.match(checks[0].msg, /could not check the professional-work rule/);

  const brokenPlaybook = tmp('rules-broken-playbook-');
  fs.cpSync(path.join(ROOT, 'global'), path.join(brokenPlaybook, 'global'), { recursive: true });
  fs.rmSync(path.join(brokenPlaybook, 'global', 'standards', 'professional-work', 'playbooks', 'code-review', 'playbook.md'));
  const missPb = ruleDoctorChecks({ ...opts(h), engineRoot: brokenPlaybook });
  assert.ok(missPb.some((c) => c.level === 'fail' && /cites a missing file:.*code-review/.test(c.msg)));

  const home = tmp('rules-machine-');
  const aikHomeDir = tmp('rules-aikhome-');
  const base = path.join(tmp('rules-umbrella-'), 'team');
  fs.mkdirSync(base, { recursive: true });
  const a = path.join(base, 'alpha-aik');
  const b = path.join(base, 'beta-aik');
  fs.cpSync(demo, a, { recursive: true });
  fs.cpSync(demo, b, { recursive: true });
  write(path.join(aikHomeDir, 'workspaces.json'), JSON.stringify({
    workspaces: [
      { name: 'alpha-aik', team: 'Alpha', path: fs.realpathSync(a), added: '2026-01-01' },
      { name: 'beta-aik', team: 'Beta', path: fs.realpathSync(b), added: '2026-01-01' },
    ],
  }, null, 2));
  const multi = aik(['doctor', '--skip-tools'], { cwd: base, env: {
    HOME: home, AIK_HOME: aikHomeDir,
    // a person's terminal: the agent markers of the client running the suite would make aik answer in JSON (isAgentMode)
    AIK_AGENT: '', CURSOR_AGENT: '', CLAUDECODE: '', CLAUDE_CODE_ENTRYPOINT: '', CODEX_CI: '', CODEX_THREAD_ID: '', CODEX_SANDBOX: '', ANTIGRAVITY_AGENT: '', GEMINI_CLI: '',
  } });
  assert.match(multi.stdout, /professional-work rule is not installed for Cursor/);
  assert.match(multi.stderr, /More than one workspace is under this folder/);
  assert.equal(multi.status, 1);
});

test('a failed write removes its temp file', () => {
  const dir = tmp('rules-atomic-');
  const dest = path.join(dir, 'rule.mdc');
  fs.mkdirSync(path.join(dest, 'inner'), { recursive: true });
  assert.throws(() => writeAtomic(dest, 'text'));
  assert.deepEqual(listFiles(dir), ['rule.mdc', path.join('rule.mdc', 'inner')], 'no .tmp file left');
  const ok = path.join(dir, 'ok.mdc');
  writeAtomic(ok, 'text');
  assert.equal(readFile(ok), 'text');
});

// ---- the content contract of what is installed --------------------------------------------------------------------------

test('the installed rule is short, names its precedence, and its read orders point at files that exist', () => {
  const source = readFile(RULE_SOURCE);
  assert.ok(source.split('\n').length <= 60, 'the always-applied rule stays short: it is paid for in every chat');
  assert.match(source, /`AGENTS\.md`, `WORKING-AGREEMENT\.md`, and declared templates and conventions/);
  assert.match(source, /win over this rule, unless following them would conflict with safety or factual integrity/);
  assert.match(source, /A localized change to existing code follows the non-negotiables and the project's own conventions/);
  assert.match(source, /apply to all work in every project, including code/);
  assert.match(source, /unless a playbook asks you to state it/);
  assert.doesNotMatch(source, /moderate/, 'the standard trigger uses observable conditions');
  assert.match(source, /new product, screen, prototype, service, architecture or technology choice, or a new dependency/);
  assert.match(source, /Failure condition/);

  const text = renderRule('cursor');
  const cited = [...text.matchAll(/`(\/[^`]+\.md)`/g)].map((m) => m[1]);
  assert.equal(cited.length, 6, 'six read orders');
  for (const p of cited) assert.ok(fs.existsSync(p), `${p} exists`);
  assert.ok(cited.every((p) => p.startsWith(standardsDir())), 'every path is under the engine standards folder');
  assert.ok(cited.some((p) => p.endsWith(path.join('code-review', 'playbook.md'))));
  assert.ok(cited.some((p) => p.endsWith(path.join('knowledge-work', 'playbook.md'))));
  assert.ok(cited.some((p) => p.endsWith(path.join('change-and-versioning', 'playbook.md'))));
});

test('the rule names field continuity and routes knowledge work to its playbook', () => {
  const source = readFile(RULE_SOURCE);
  assert.match(source, /^## Field and role, kept current$/m);
  assert.match(
    source,
    /Ingest, structure, document, map, search, onboard, or explain from a body of material.*knowledge-work\/playbook\.md/,
  );
});

test('the rule routes change and versioning work to its playbook', () => {
  const source = readFile(RULE_SOURCE);
  assert.match(
    source,
    /amendment or change to something that already exists.*change-and-versioning\/playbook\.md/,
  );
  assert.match(source, /establish the baseline first and write around the delta/);
});

test('every sample the change-and-versioning playbook cites exists, and each sample is cited', () => {
  const dir = path.join(PLAYBOOKS, 'change-and-versioning');
  const playbook = readFile(path.join(dir, 'playbook.md'));
  const cited = [...new Set([...playbook.matchAll(/`(samples\/[^`\s]+)`/g)].map((m) => m[1]))];
  assert.equal(cited.length, 4);
  for (const c of cited) assert.ok(fs.existsSync(path.join(dir, c)), c);
  const names = fs.readdirSync(path.join(dir, 'samples')).filter((f) => f.endsWith('.md'));
  for (const name of names) assert.ok(cited.includes(`samples/${name}`), name);
});

test('change-and-versioning samples carry the illustrative banner and avoid status words as delta labels', () => {
  const dir = path.join(PLAYBOOKS, 'change-and-versioning', 'samples');
  const allowed = /^(NEW|CHANGED|REMOVED|UNCHANGED|IMPACTED|OPEN)( — verify.*)?$/i;
  for (const name of fs.readdirSync(dir).filter((f) => f.endsWith('.md'))) {
    const text = readFile(path.join(dir, name));
    assert.match(text, /fictional and illustrative/i, name);
    assert.doesNotMatch(text, /\|\s*PROPOSED\s*\|/, `${name}: PROPOSED is a status, not a delta label`);
    for (const row of text.split('\n').filter((l) => l.startsWith('|') && l.includes('|'))) {
      const cells = row.split('|').map((c) => c.trim()).filter(Boolean);
      if (cells.length < 2) continue;
      const labelCell = cells[cells.length - 1];
      if (/^(Area|Item|Label|---)/i.test(labelCell)) continue;
      if (!/^(NEW|CHANGED|REMOVED|UNCHANGED|IMPACTED|OPEN)/i.test(labelCell)) continue;
      for (const part of labelCell.split(/[/,]/).map((s) => s.trim())) {
        if (!part) continue;
        assert.ok(allowed.test(part) || /^IMPACTED\b/.test(part), `${name}: ${part}`);
      }
    }
  }
});

test('every relative path and link in the shipped standard, playbooks and samples resolves to a file that exists', () => {
  const missing = [];
  for (const file of shippedFiles().filter((f) => f !== RULE_SOURCE)) {
    const text = readFile(file).replace(/```[\s\S]*?```/g, '');
    const refs = [
      ...[...text.matchAll(/\]\(([^)#\s]+)(?:#[^)]*)?\)/g)].map((m) => m[1]),
      ...[...text.matchAll(/`((?:\.\.\/)+[^`\s]+\.md|samples\/[^`\s]+|[a-z-]+\/playbook\.md)`/g)].map((m) => m[1]),
    ].filter((r) => !/^[a-z]+:/.test(r));
    for (const ref of refs) {
      const base = ref.startsWith('samples/') ? path.dirname(file) : path.dirname(file);
      if (!fs.existsSync(path.resolve(base, ref))) missing.push(`${path.relative(ROOT, file)} -> ${ref}`);
    }
  }
  assert.deepEqual(missing, []);
});

test('every sample the engineering playbook cites exists, and each sample pack is cited', () => {
  const playbook = readFile(path.join(PLAYBOOKS, 'engineering-artifacts', 'playbook.md'));
  const cited = [...new Set([...playbook.matchAll(/`(samples\/[^`\s]+)`/g)].map((m) => m[1]))];
  assert.ok(cited.length >= 8);
  for (const c of cited) assert.ok(fs.existsSync(path.join(PLAYBOOKS, 'engineering-artifacts', c)), c);
  for (const pack of ['authentication-document-pack', 'backlog-decomposition', 'engineering-work-samples']) {
    assert.ok(cited.some((c) => c.startsWith(`samples/${pack}`)), pack);
  }
});

// ---- no rule in two layers ----------------------------------------------------------------------------------------------

const words = (s) => s.toLowerCase().replace(/[^a-z0-9\s]/g, ' ').split(/\s+/).filter(Boolean);

/** The prose of a file as normalised units (sentences and table cells), without code blocks, headings and links' targets. */
function units(file) {
  const text = readFile(file).replace(/```[\s\S]*?```/g, '').replace(/<!--[\s\S]*?-->/g, '').replace(/\]\([^)]*\)/g, ']');
  const out = [];
  for (const raw of text.split('\n')) {
    const line = raw.replace(/^\s*(?:[-*]|\d+\.)\s+/, '').replace(/^#+\s+/, '');
    if (!line.trim() || /^\|?[\s:|-]+\|?$/.test(line)) continue;
    for (const cell of line.split('|')) {
      for (const sentence of cell.split(/(?<=[.!?])\s+/)) out.push(words(sentence.replace(/[*`]/g, '')));
    }
  }
  return out.filter((w) => w.length >= 6);
}

test('no normative sentence appears in more than one of the core rule, the standard, the playbooks and the checks', () => {
  const files = shippedFiles().filter((f) => !f.includes(`${path.sep}samples${path.sep}`));
  assert.equal(files.length, 9, 'core rule, standard, five playbooks, engineering checks, stack checks');
  const seen = new Map();
  const shingles = new Map();
  for (const f of files) {
    const name = path.relative(ROOT, f);
    for (const u of units(f)) {
      const key = u.join(' ');
      if (u.length >= 8) {
        if (!seen.has(key)) seen.set(key, new Set());
        seen.get(key).add(name);
      }
      for (let i = 0; i + 9 <= u.length; i++) {
        const sh = u.slice(i, i + 9).join(' ');
        if (!shingles.has(sh)) shingles.set(sh, new Set());
        shingles.get(sh).add(name);
      }
    }
  }
  const sentences = [...seen].filter(([, set]) => set.size > 1).map(([k, set]) => `${[...set].join(' + ')}: "${k}"`);
  assert.deepEqual(sentences, [], 'the same sentence is stated in two layers');
  const phrases = [...shingles].filter(([, set]) => set.size > 1).map(([k, set]) => `${[...set].join(' + ')}: "${k}"`);
  assert.deepEqual(phrases.slice(0, 5), [], 'the same nine-word phrase is stated in two layers');
});

test('no master prompt ships: the copy/paste prompts of the source packs are not in the standard', () => {
  for (const f of shippedFiles()) {
    const text = readFile(f);
    assert.doesNotMatch(text, /master (system )?(prompt|instruction)/i, path.relative(ROOT, f));
    assert.doesNotMatch(text, /before the AI era/i, path.relative(ROOT, f));
  }
});

// ---- one severity scale -------------------------------------------------------------------------------------------------

test('review severity is Blocking / Important / Minor / Question everywhere, and Important never blocks a merge', () => {
  const old = /\b(Blocker|Major|Suggestion|Nitpick|Nit)\b/;
  for (const f of shippedFiles()) assert.doesNotMatch(readFile(f), old, `${path.relative(ROOT, f)} uses a label outside the scale`);
  const review = readFile(path.join(PLAYBOOKS, 'code-review', 'playbook.md'));
  for (const label of ['Blocking', 'Important', 'Minor', 'Question']) assert.match(review, new RegExp(`\\*\\*${label}\\*\\* —`), label);
  assert.match(review, /Important never blocks the merge/);
  const decisions = ['Approve', 'Approve with non-blocking feedback', 'Request changes', 'Needs clarification'];
  for (const d of decisions) assert.ok(review.includes(`**${d}**`), d);
  const stack = readFile(path.join(PLAYBOOKS, 'stack-checks.md'));
  const labels = new Set([...stack.matchAll(/> \*\*(\w+)\*\* —/g)].map((m) => m[1]));
  assert.deepEqual([...labels].sort(), ['Blocking', 'Important', 'Minor']);
  assert.equal(fs.existsSync(path.join(SAMPLES, 'engineering-work-samples', '04-pr-review-guide.md')), false, 'the old guide is not shipped');
});

// ---- the corrected samples stay corrected -------------------------------------------------------------------------------

test('the authentication pack: one ID scheme, a delivery path for every requirement, generic login failure, no gap in the numbering', () => {
  const pack = path.join(SAMPLES, 'authentication-document-pack');
  const names = fs.readdirSync(pack).sort();
  assert.deepEqual(names.map((n) => n.slice(0, 2)), ['00', '01', '02', '03', '04', '05', '06', '07']);
  const all = names.map((n) => readFile(path.join(pack, n))).join('\n');
  assert.deepEqual(all.match(/(?<![A-Z>]-)AUTH-0\d\d|authentication-service-traditional-tdd|§8\.[12]/g) ?? [], [], 'no second ID scheme, no stale file name, no section that does not exist');
  assert.deepEqual(all.match(/locked-account response|mapped locked/gi) ?? [], []);

  const requirements = [...readFile(path.join(pack, '01-business-requirements.md')).matchAll(/^\| (BR-AUTH-001\.\d\d) \|/gm)].map((m) => m[1]);
  assert.equal(requirements.length, 10);
  const backlog = readFile(path.join(pack, '07-delivery-backlog.md'));
  const matrix = backlog.slice(backlog.indexOf('## 7. Traceability'));
  for (const id of requirements) {
    const n = id.slice(-2);
    assert.ok(new RegExp(`BR-AUTH-001\\.(${n}|\\d\\d, \\.${n})`).test(matrix), `${id} has a Story in the traceability matrix`);
  }
  assert.match(matrix, /BR-AUTH-001\.03 \| AUTH-112, AUTH-114/, 'AUTH-114 cites .03, so the matrix lists it for .03');
  assert.match(backlog, /### Story AUTH-114 – Lock login after repeated failures/);
  assert.ok(backlog.split('\n').length < 300, 'the backlog is the slimmed one');
  for (const story of backlog.split(/^### Story /m).slice(1).map((s) => s.split(/^## /m)[0])) assert.equal((story.match(/\*\*References\*\*/g) ?? []).length, 1, 'one References block per Story');
  assert.doesNotMatch(backlog, /^\*\*(EAC|FAC)-/m, 'no acceptance criteria restated at Epic or Feature level');
  assert.match(backlog, /`REQ-INVALID`/);
});

test('the backlog decomposition pack uses the authentication pack IDs and has no single-Story Feature', () => {
  const dir = path.join(SAMPLES, 'backlog-decomposition');
  const text = fs.readdirSync(dir).map((n) => readFile(path.join(dir, n))).join('\n');
  assert.doesNotMatch(text, /US-AUTH-|AUTH-F0|AUTH-EPIC|BR-AUTH-0\d\b|AUTH-001 for|UserLoginSucceeded|AUTH-TDD|AUTH-BR/);
  assert.match(text, /BR-AUTH-001\.04/);
  assert.match(text, /AUTH-FAILED/);
  assert.match(text, /REQ-INVALID/);
  const pack = readFile(path.join(SAMPLES, 'authentication-document-pack', '07-delivery-backlog.md'));
  const stories = (feature) => [...pack.matchAll(new RegExp(`\\*\\*Parent Feature:\\*\\* ${feature}`, 'g'))].length;
  for (const feature of ['AUTH-110', 'AUTH-120', 'AUTH-130']) assert.ok(stories(feature) >= 2, `${feature} holds at least two Stories`);
});

test('the PoC sample is dated after the incident and defect it cites, and its illustrative numbers are physically possible', () => {
  const dir = path.join(SAMPLES, 'engineering-work-samples');
  const poc = readFile(path.join(dir, '03-kafka-parallel-consumer-poc.md'));
  const rca = readFile(path.join(dir, '02-production-rca.md'));
  const defect = readFile(path.join(dir, '01-qe-defect.md'));
  const day = (s, re) => Number(re.exec(s)[1]);
  const incident = day(rca, /\| Incident date \| (\d+) Nov 2026/);
  const found = day(defect, /Found by \/ date \| QE \/ (\d+) Nov 2026/);
  const rcaDate = day(rca, /\| RCA date \| (\d+) Nov 2026/);
  const pocDate = day(poc, /\| Date \| (\d+) Nov 2026/);
  assert.ok(incident < found && found < rcaDate && rcaDate < pocDate, `incident ${incident} < defect ${found} < RCA ${rcaDate} < PoC ${pocDate}`);
  assert.match(defect, /linked on 13 Nov 2026/, 'the defect cites the RCA only from the day the RCA was issued');
  assert.match(poc, /illustrative, not measured/);

  const call = Number(/Average downstream call \| ([\d.]+) s/.exec(poc)[1]);
  const rows = [...poc.matchAll(/^\| ([^|]+) \| (\d+) \| (\d+) msg\/s \| ([\d.]+) s \|/gm)].map((m) => ({ name: m[1], inFlight: Number(m[2]), throughput: Number(m[3]), p95: Number(m[4]) }));
  assert.equal(rows.length, 4);
  for (const r of rows) {
    assert.ok(r.throughput <= r.inFlight / call, `${r.name}: ${r.throughput} msg/s cannot exceed ${r.inFlight} calls in flight / ${call} s`);
    assert.ok(r.throughput >= r.inFlight / (r.p95 * 1.5), `${r.name}: throughput is not absurdly below what the latency allows`);
  }
  const peak = Number(/Peak input rate \| (\d+) records\/s/.exec(poc)[1]);
  assert.ok(peak <= rows[0].inFlight / call, 'the stated peak input is something the sequential baseline can sustain');

  // the RCA's figures follow from the same workload: late payments = peak backlog above normal lag; drain time = backlog / (ceiling - input)
  const ceiling = rows[0].inFlight / call;
  const peakLag = Number(/to ([\d,]+) records/.exec(rca)[1].replace(',', ''));
  const normalLag = Number(/approximately (\d+) to/.exec(rca)[1]);
  assert.equal(Number(/- ([\d,]+) payments were processed later/.exec(rca)[1].replace(',', '')), peakLag - normalLag);
  assert.ok(peakLag < 5000, 'a backlog this size cannot have been built and drained at the stated rates if it is in the tens of thousands');
  const drainSec = (peakLag - normalLag) / (ceiling - peak);
  const [h, m] = /\| (10:\d\d) \| Lag returns to normal/.exec(rca)[1].split(':').map(Number);
  const normalAt = h * 60 + m;
  assert.ok(Math.abs(10 * 60 + 19 + drainSec / 60 - normalAt) < 1.5, 'lag returns to normal when the drain from 10:19 says it does');
  assert.match(rca, /Per-instance concurrency reduced from 4 to 2/);
  assert.match(rca, /restored to 4 and replicas increased from 6 to 9/);
});

test('the defect sample no longer carries a generic workflow diagram or asks to confirm a root cause the RCA states, and nothing links to the removed guide', () => {
  const dir = path.join(SAMPLES, 'engineering-work-samples');
  const defect = readFile(path.join(dir, '01-qe-defect.md'));
  assert.doesNotMatch(defect, /stateDiagram|Defect workflow|Investigation requested/);
  assert.match(defect, /02-production-rca\.md/);
  for (const f of fs.readdirSync(dir)) assert.doesNotMatch(readFile(path.join(dir, f)), /04-pr-review-guide|PR review guide/);
});

// ---- tool and lifecycle neutrality --------------------------------------------------------------------------------------

test('the tracker examples and the neutral level-names rule each appear once under global/, and Rally nowhere else', () => {
  const hits = { tracker: [], levels: [], rally: [] };
  const walk = (dir) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, e.name);
      if (e.isDirectory()) { walk(p); continue; }
      if (/\brally\b/i.test(e.name)) hits.rally.push(`${path.relative(ROOT, p)} (file name)`);
      readFile(p).split('\n').forEach((line, i) => {
        const at = `${path.relative(ROOT, p)}:${i + 1}`;
        const isList = line.includes('for example Jira, Rally, Azure Boards, ClickUp, Monday.com, Trello, Linear or GitHub Issues');
        if (isList) hits.tracker.push(at);
        if (/neutral level names/i.test(line)) hits.levels.push(at);
        if (/\brally\b/i.test(line) && !isList) hits.rally.push(at);
      });
    }
  };
  walk(path.join(ROOT, 'global'));
  assert.equal(hits.tracker.length, 1, `one line with the tracker list: ${hits.tracker}`);
  assert.equal(hits.levels.length, 1, `one line with the neutral level-names rule: ${hits.levels}`);
  assert.ok(hits.tracker[0].endsWith('engineering-artifacts/playbook.md:5') || hits.tracker[0].includes(path.join('engineering-artifacts', 'playbook.md')), 'both live in the engineering-artifacts playbook');
  assert.ok(hits.levels[0].includes(path.join('engineering-artifacts', 'playbook.md')));
  assert.deepEqual(hits.rally, []);
});

test('the knowledge-work playbook names no specific product as required', () => {
  const playbook = readFile(path.join(PLAYBOOKS, 'knowledge-work', 'playbook.md'));
  // Common doc platforms and search products — must not appear as mandatory tooling.
  const products = [
    'Confluence',
    'Notion',
    'SharePoint',
    'Docusaurus',
    'MediaWiki',
    'Elasticsearch',
    'Algolia',
    'Jira',
    'GitBook',
    'Slab',
  ];
  const required = /\b(must use|required to use|you must adopt|mandatory tool|required platform)\b/i;
  for (const name of products) {
    const re = new RegExp(`${required.source}[^\\n]{0,80}${name}|${name}[^\\n]{0,80}${required.source}`, 'i');
    assert.doesNotMatch(playbook, re, `${name} must not be named as required`);
  }
});

test('the engineering playbook is lifecycle-neutral and says the level names are its own, once each', () => {
  const playbook = readFile(path.join(PLAYBOOKS, 'engineering-artifacts', 'playbook.md'));
  assert.equal((playbook.match(/any delivery lifecycle \(SDLC, PDLC, waterfall, iterative, agile, hybrid, AI-assisted\)/g) ?? []).length, 1);
  assert.equal((playbook.match(/neutral level names: use the tool's own names/g) ?? []).length, 1);
  assert.equal((playbook.match(/Show only the levels the work justifies/g) ?? []).length, 1, 'the drop-a-level rule stays in section 8 only');
});
