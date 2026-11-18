// The machine-wide professional-work rule: one always-applied rule that tells the model how to understand a request, scale an answer,
// avoid invention and false completion, and which playbook to read for engineering documents, code review and design-and-build work.
//
// Source: global/rules/aik-professional-work.md (carries the marker and a {{standards_dir}} token). The standard, playbooks and samples
// it points to (global/standards/professional-work/) stay in the installed engine; the installed rule carries their absolute path.
//
// One text, four registrations (locations and loading rules are from each tool's own documentation, see docs/install.md):
//   - Cursor:       ~/.cursor/rules/aik-professional-work.mdc          `alwaysApply: true` frontmatter; always written.
//   - Claude Code:  ~/.claude/rules/aik-professional-work.md           plain Markdown (no `paths`, so it loads at launch); only when ~/.claude exists.
//   - Codex:        $CODEX_HOME (default ~/.codex)/AGENTS.md           the user's own file: aik owns ONLY a marker-delimited block in it; only when the
//                   Codex home exists; not written when a non-empty AGENTS.override.md exists (Codex reads only the first non-empty global file).
//   - Antigravity:  ~/.gemini/config/rules/aik-professional-work.md    `trigger: always_on` frontmatter (without a valid trigger Antigravity
//                   silently discards the file); only when ~/.gemini exists.
// aik never creates a Claude Code, Codex or Antigravity setup by itself.
//
// Ownership: a whole file (Cursor, Claude Code, Antigravity) is ours only if it is a regular file that carries the marker; otherwise it is
// left alone and reported. In Codex's AGENTS.md only the block between the begin and end marker lines is ours, and text outside it is never
// changed; an unterminated, repeated or nested marker, or a symlinked AGENTS.md, is treated as not ours. Writes are atomic (temp file,
// then rename), so a second run changes nothing. Used by `aik update`, `aik init` and install.sh (`node src/globalrules.mjs apply`).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { isMain } from '../engine/scripts/lib/fs-safe.mjs';
import { ENGINE_ROOT } from './managed.mjs';
import { RULE_MARKER, RULE_NAME, globalRulesDir, claudeRulesDir, codexHome, geminiRulesDir } from './home.mjs';

const SOURCE = ['global', 'rules', `${RULE_NAME}.md`];
const STANDARDS = ['global', 'standards', 'professional-work'];
const DESCRIPTION = 'Professional work standard. How to understand a request, scale the answer, avoid invention and false completion, and which aik playbook to read for engineering documents, code review and design-and-build work.';
const CURSOR_FRONTMATTER = ['---', `description: ${DESCRIPTION}`, 'alwaysApply: true', '---', ''].join('\n');
// Antigravity discards a rules file whose frontmatter lacks a valid `trigger`; always_on puts the rule in every turn.
export const ANTIGRAVITY_FRONTMATTER = ['---', 'trigger: always_on', `description: "${DESCRIPTION}"`, '---', ''].join('\n');
export const CODEX_BEGIN = `<!-- ${RULE_MARKER}:begin professional-work -->`;
export const CODEX_END = `<!-- ${RULE_MARKER}:end -->`;
export const TARGETS = ['cursor', 'claude', 'codex', 'antigravity'];

/** The absolute folder of the standard, playbooks and samples inside the engine at `engineRoot`. */
export const standardsDir = (engineRoot = ENGINE_ROOT) => path.join(engineRoot, ...STANDARDS);

/** The text of the rule for one target, with the standards path filled in. For `codex` this is the managed block, markers included. */
export function renderRule(target, engineRoot = ENGINE_ROOT) {
  if (!TARGETS.includes(target)) throw new Error(`Engine bug: unknown rule target ${target}`);
  const dir = standardsDir(engineRoot);
  if (!fs.existsSync(path.join(dir, 'standard.md'))) throw new Error(`Engine bug: ${dir} has no standard.md`);
  const body = fs.readFileSync(path.join(engineRoot, ...SOURCE), 'utf8').replaceAll('{{standards_dir}}', () => dir);
  if (/\{\{[a-z_]+\}\}/.test(body)) throw new Error('Engine bug: the global rule has a token this generator does not fill');
  if (!body.includes(RULE_MARKER)) throw new Error('Engine bug: the global rule lacks its marker');
  if (body.includes(`${RULE_MARKER}:begin`) || body.includes(`${RULE_MARKER}:end`)) throw new Error('Engine bug: the global rule text contains a Codex block marker');
  if (target === 'cursor') return CURSOR_FRONTMATTER + body;
  if (target === 'antigravity') return ANTIGRAVITY_FRONTMATTER + body;
  if (target === 'codex') return `${CODEX_BEGIN}\n${body.replace(/\n+$/, '')}\n${CODEX_END}\n`;
  return body;
}

/** 'absent' | 'ours' | 'foreign'. Only a regular, non-symlink file that carries the marker is ours. */
export function ruleFileState(file) {
  let st;
  try { st = fs.lstatSync(file); } catch { return 'absent'; }
  if (!st.isFile()) return 'foreign';
  return fs.readFileSync(file, 'utf8').includes(RULE_MARKER) ? 'ours' : 'foreign';
}

// ---- Codex: a managed block inside the user's own AGENTS.md ---------------------------------------------------------------

/**
 * Where the managed block is in `text`: { kind: 'none' } (no marker at all), { kind: 'block', start, end } (exactly one begin line, then
 * exactly one end line; `end` is after that line's newline) or { kind: 'malformed' } (unterminated, repeated, nested, reversed, or a marker
 * not alone on its line). A malformed file is never edited.
 */
export function findCodexBlock(text) {
  let offset = 0;
  const begins = [];
  const ends = [];
  let stray = false;
  for (const line of text.split('\n')) {
    const bare = line.trim();
    const next = offset + line.length + 1;
    if (bare === CODEX_BEGIN) begins.push({ start: offset, next });
    else if (bare === CODEX_END) ends.push({ start: offset, next });
    else if (line.includes(`${RULE_MARKER}:begin`) || line.includes(`${RULE_MARKER}:end`)) stray = true;
    offset = next;
  }
  if (stray) return { kind: 'malformed' };
  if (!begins.length && !ends.length) return { kind: 'none' };
  if (begins.length !== 1 || ends.length !== 1 || ends[0].start < begins[0].start) return { kind: 'malformed' };
  return { kind: 'block', start: begins[0].start, end: Math.min(ends[0].next, text.length) };
}

/** `text` with the managed block replaced by `block`, or `block` appended after one blank line when there is none yet. */
export function withCodexBlock(text, block) {
  const found = findCodexBlock(text);
  if (found.kind === 'block') return text.slice(0, found.start) + block + text.slice(found.end);
  if (text === '') return block;
  return `${text}${text.endsWith('\n') ? '\n' : '\n\n'}${block}`;
}

/** `text` without the managed block; the one blank line install put before a block at the end of the file goes with it. */
export function withoutCodexBlock(text) {
  const found = findCodexBlock(text);
  if (found.kind !== 'block') return text;
  let before = text.slice(0, found.start);
  const after = text.slice(found.end);
  if (after === '' && before.endsWith('\n\n')) before = before.slice(0, -1);
  return before + after;
}

/** True when `file` exists and is not empty (a symlink is followed, as Codex would; an unreadable file counts as not empty). */
function nonEmptyFile(file) {
  try { return fs.statSync(file).size > 0; } catch (e) { return e.code !== 'ENOENT' && e.code !== 'ENOTDIR'; }
}

/**
 * The state of Codex's global file for the rule: { state, text?, reason? } where state is 'overridden' (a non-empty AGENTS.override.md
 * makes Codex ignore AGENTS.md), 'absent', 'none' (the user's file has no aik block), 'ours' (one valid block) or 'foreign' (a symlink or
 * other non-regular file, or markers we will not edit around).
 */
export function codexFileState(codexDir) {
  const file = path.join(codexDir, 'AGENTS.md');
  if (nonEmptyFile(path.join(codexDir, 'AGENTS.override.md'))) return { state: 'overridden', file };
  let st;
  try { st = fs.lstatSync(file); } catch { return { state: 'absent', file }; }
  if (!st.isFile()) return { state: 'foreign', file, reason: 'is a symlink or not a regular file' };
  const text = fs.readFileSync(file, 'utf8');
  const found = findCodexBlock(text);
  if (found.kind === 'malformed') return { state: 'foreign', file, text, reason: 'has an aik marker that is unterminated, repeated, nested or not alone on its line' };
  return { state: found.kind === 'block' ? 'ours' : 'none', file, text };
}

// ---- targets ----------------------------------------------------------------------------------------------------------------

const isDir = (p) => { try { return fs.statSync(p).isDirectory(); } catch { return false; } };
const defaultCodexDir = () => codexHome();

function targetsFor({ cursorDir, claudeDir, codexDir, geminiDir }) {
  const claudeHome = path.dirname(claudeDir);
  const geminiHome = path.dirname(path.dirname(geminiDir));
  const codexUsable = typeof codexDir === 'string';
  const codexLabel = process.env.CODEX_HOME && codexUsable ? shown(codexDir) : '~/.codex';
  return [
    { target: 'cursor', file: path.join(cursorDir, `${RULE_NAME}.mdc`), enabled: true, home: '~/.cursor' },
    { target: 'claude', file: path.join(claudeDir, `${RULE_NAME}.md`), enabled: isDir(claudeHome), home: '~/.claude' },
    { target: 'codex', file: path.join(codexUsable ? codexDir : os.homedir(), 'AGENTS.md'), enabled: codexUsable && isDir(codexDir), home: codexUsable ? codexLabel : 'CODEX_HOME (not an absolute path)', dir: codexDir },
    { target: 'antigravity', file: path.join(geminiDir, `${RULE_NAME}.md`), enabled: isDir(geminiHome), home: '~/.gemini' },
  ];
}

/** Write through a temp file and rename, keeping an existing file's permissions; the temp file is removed if anything fails, so no `.tmp` is left behind. */
export function writeAtomic(file, text) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  try {
    let mode;
    try { mode = fs.lstatSync(file).mode & 0o777; } catch { mode = undefined; }
    fs.writeFileSync(tmp, text);
    if (mode !== undefined) fs.chmodSync(tmp, mode);
    fs.renameSync(tmp, file);
  } catch (e) {
    fs.rmSync(tmp, { force: true });
    throw e;
  }
}

const withDefaults = (o) => ({
  cursorDir: o.cursorDir ?? globalRulesDir(),
  claudeDir: o.claudeDir ?? claudeRulesDir(),
  codexDir: o.codexDir === undefined ? defaultCodexDir() : o.codexDir,
  geminiDir: o.geminiDir ?? geminiRulesDir(),
});

/**
 * Install or refresh the rule. With `dryRun` nothing is written and the rows say what would happen.
 * @returns {{ target: string, file: string, action: 'installed' | 'updated' | 'unchanged' | 'foreign' | 'skipped' | 'overridden', home?: string, reason?: string }[]}
 */
export function installGlobalRules({ engineRoot = ENGINE_ROOT, dryRun = false, ...dirs } = {}) {
  const rows = [];
  for (const t of targetsFor(withDefaults(dirs))) {
    if (!t.enabled) { rows.push({ target: t.target, file: t.file, action: 'skipped', home: t.home }); continue; }
    const text = renderRule(t.target, engineRoot);
    if (t.target === 'codex') { rows.push(installCodex(t, text, dryRun)); continue; }
    const state = ruleFileState(t.file);
    let action;
    if (state === 'foreign') action = 'foreign';
    else if (state === 'ours' && fs.readFileSync(t.file, 'utf8') === text) action = 'unchanged';
    else action = state === 'ours' ? 'updated' : 'installed';
    if (!dryRun && (action === 'installed' || action === 'updated')) writeAtomic(t.file, text);
    rows.push({ target: t.target, file: t.file, action });
  }
  return rows;
}

function installCodex(t, block, dryRun) {
  const s = codexFileState(t.dir);
  const row = (action, extra = {}) => ({ target: 'codex', file: s.file, action, ...extra });
  if (s.state === 'overridden') return row('overridden', { overrideFile: path.join(t.dir, 'AGENTS.override.md') });
  if (s.state === 'foreign') return row('foreign', { reason: s.reason });
  const current = s.text ?? '';
  const next = withCodexBlock(current, block);
  if (s.state === 'ours' && next === current) return row('unchanged');
  if (!dryRun) writeAtomic(s.file, next);
  return row(s.state === 'ours' ? 'updated' : 'installed');
}

/** Remove what is ours: whole files for Cursor, Claude Code and Antigravity, only the block for Codex. A file that is not ours stays. @returns {{ target: string, file: string, action: 'removed' | 'foreign' | 'absent' }[]} */
export function removeGlobalRules({ dryRun = false, ...dirs } = {}) {
  return targetsFor(withDefaults(dirs)).map((t) => {
    if (t.target === 'codex') return removeCodex(t, dryRun);
    const state = ruleFileState(t.file);
    if (state === 'ours' && !dryRun) fs.rmSync(t.file);
    return { target: t.target, file: t.file, action: state === 'ours' ? 'removed' : state };
  });
}

function removeCodex(t, dryRun) {
  const file = t.file;
  if (typeof t.dir !== 'string') return { target: 'codex', file, action: 'absent' };
  let st;
  try { st = fs.lstatSync(file); } catch { return { target: 'codex', file, action: 'absent' }; }
  if (!st.isFile()) return { target: 'codex', file, action: 'foreign' };
  const text = fs.readFileSync(file, 'utf8');
  const found = findCodexBlock(text);
  if (found.kind === 'malformed') return { target: 'codex', file, action: 'foreign' };
  if (found.kind === 'none') return { target: 'codex', file, action: 'absent' };
  const rest = withoutCodexBlock(text);
  if (!dryRun) { if (rest === '') fs.rmSync(file); else writeAtomic(file, rest); }
  return { target: 'codex', file, action: 'removed' };
}

/**
 * What is installed, read only: for each target 'current' | 'outdated' | 'absent' | 'foreign', 'skipped' when the tool's folder does not
 * exist, and for Codex 'overridden' when a non-empty AGENTS.override.md makes Codex ignore AGENTS.md.
 */
export function globalRuleStatus({ engineRoot = ENGINE_ROOT, ...dirs } = {}) {
  const out = {};
  for (const t of targetsFor(withDefaults(dirs))) {
    if (t.target === 'codex') {
      if (!t.enabled) { out.codex = 'skipped'; continue; }
      const s = codexFileState(t.dir);
      if (s.state === 'ours') out.codex = withCodexBlock(s.text, renderRule('codex', engineRoot)) === s.text ? 'current' : 'outdated';
      else out.codex = s.state === 'none' ? 'absent' : s.state;
      continue;
    }
    const state = ruleFileState(t.file);
    if (state === 'ours') out[t.target] = fs.readFileSync(t.file, 'utf8') === renderRule(t.target, engineRoot) ? 'current' : 'outdated';
    else if (state === 'absent' && !t.enabled) out[t.target] = 'skipped';
    else out[t.target] = state;
  }
  return out;
}

function shown(file) { return file.startsWith(os.homedir() + path.sep) ? `~${file.slice(os.homedir().length)}` : file; }
const LABEL = { cursor: 'Cursor', claude: 'Claude Code', codex: 'Codex', antigravity: 'Antigravity' };
const skipped = (r) => `skipped (no ${r.home} folder)`;
const foreignWord = (r) => (r.target === 'codex' ? 'left alone (AGENTS.md has markers or a link aik will not edit around)' : 'left alone (not an aik file)');
const overriddenWord = 'overridden (a non-empty AGENTS.override.md wins, so nothing was written)';

/** The one-line summary `aik update` and `aik init` print for a set of rows, a note for each file left alone, and the paths written. */
export function summarizeRuleRows(rows, { check = false } = {}) {
  const word = (r) => {
    if (r.action === 'skipped') return skipped(r);
    if (r.action === 'foreign') return foreignWord(r);
    if (r.action === 'overridden') return overriddenWord;
    if (r.action === 'unchanged') return 'already current';
    if (r.action === 'installed') return check ? 'would be installed' : 'installed';
    return check ? 'would be refreshed' : 'refreshed';
  };
  const line = rows.map((r) => `${LABEL[r.target]} ${word(r)}`).join('; ');
  const notes = [];
  for (const r of rows) {
    if (r.action === 'foreign') notes.push(r.target === 'codex' ? `${shown(r.file)} ${r.reason}, so it was left alone` : `${shown(r.file)} exists and is not the aik rule, so it was left alone`);
    if (r.action === 'overridden') notes.push(`${shown(r.overrideFile)} exists and is not empty, so Codex ignores ${shown(r.file)} and the rule was not written for Codex. Empty or rename it, then run \`aik update\``);
  }
  const written = check ? [] : rows.filter((r) => r.action === 'installed' || r.action === 'updated').map((r) => shown(r.file));
  return { line, notes, written };
}

const joinLabels = (labels) => (labels.length < 2 ? labels.join('') : `${labels.slice(0, -1).join(', ')} and ${labels.at(-1)}`);

/** The checks `aik doctor` adds for the rule. A failure to read the state becomes one warning, never an exception. */
export function ruleDoctorChecks(opts = {}) {
  try {
    const rule = globalRuleStatus(opts);
    const checks = [];
    const current = TARGETS.filter((t) => rule[t] === 'current').map((t) => LABEL[t]);
    if (rule.cursor === 'current') checks.push({ level: 'ok', msg: `the professional-work rule is installed for ${joinLabels(current)}` });
    else if (rule.cursor === 'foreign') checks.push({ level: 'warn', msg: 'the professional-work rule file in ~/.cursor/rules is not the aik one, so it was left alone. Rename or remove it, then run `aik update`' });
    else checks.push({ level: 'warn', msg: `the professional-work rule is ${rule.cursor === 'outdated' ? 'out of date' : 'not installed'} for Cursor. Run \`aik update\` (or the installer) to ${rule.cursor === 'outdated' ? 'refresh' : 'install'} it` });
    for (const t of TARGETS.slice(1)) {
      const state = rule[t];
      if (state === 'outdated' || state === 'absent') checks.push({ level: 'warn', msg: `the professional-work rule is ${state === 'outdated' ? 'out of date' : 'not installed'} for ${LABEL[t]}. Run \`aik update\` to ${state === 'outdated' ? 'refresh' : 'install'} it` });
      else if (state === 'foreign') checks.push({ level: 'warn', msg: `the professional-work rule file for ${LABEL[t]} is not the aik one (or, for Codex, AGENTS.md has markers or a link aik will not edit around), so it was left alone. Fix or remove it, then run \`aik update\`` });
      else if (state === 'overridden') checks.push({ level: 'warn', msg: 'a non-empty AGENTS.override.md in the Codex home makes Codex ignore AGENTS.md, so the professional-work rule is not loaded by Codex. Empty or rename that file, then run `aik update`' });
    }
    return checks;
  } catch (e) {
    return [{ level: 'warn', msg: `could not check the professional-work rule: ${String(e.message).split('\n')[0]}` }];
  }
}

function main(argv) {
  const cmd = argv[0];
  if (cmd !== 'apply' && cmd !== 'remove' && cmd !== 'status') { console.error('usage: node globalrules.mjs apply | remove | status'); return 2; }
  if (cmd === 'status') {
    for (const [target, state] of Object.entries(globalRuleStatus())) console.log(`rule=${target} state=${state}`);
    return 0;
  }
  const rows = cmd === 'apply' ? installGlobalRules() : removeGlobalRules();
  for (const r of rows) console.log(`rule=${r.target} action=${r.action} file=${r.file}`);
  return 0;
}

if (isMain(import.meta.url)) {
  try { process.exit(main(process.argv.slice(2))); } catch (e) { console.error(`aik: ${e.message}`); process.exit(1); }
}
