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
  if (target === 'codex') {
    // inside the user's own file only the block is aik's, so the first line must not say aik rewrites the file
    const first = body.replace('`aik update` rewrites this file', '`aik update` rewrites this block; anything typed between the markers is replaced');
    if (first === body) throw new Error('Engine bug: the global rule first line changed; update the Codex wording');
    return `${CODEX_BEGIN}\n${first.replace(/\n+$/, '')}\n${CODEX_END}\n`;
  }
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
// The file is handled as bytes: markers are found in a byte-for-byte (latin1) view of it, and the bytes before and after the block are
// copied unchanged, so text in any encoding (UTF-8, a BOM, a stray 0xE9), CRLF or LF, with or without a final newline, is preserved.

export const CODEX_MAX_BYTES = 24 * 1024;
const BOM = '\xEF\xBB\xBF';
const bytesView = (buf) => buf.toString('latin1');
/** Written on the line after the begin marker when aik created the file, so `remove` knows it may delete the file it made. */
export const CODEX_CREATED = '<!-- aik created this file; removing the block deletes it only if nothing else was added -->';

/**
 * Where the managed block is in `input` (a Buffer or its latin1 view): { kind: 'none' } (no marker at all), { kind: 'block', start, end }
 * (exactly one begin line, then exactly one end line; offsets are bytes and `end` is after that line's newline) or { kind: 'malformed' }
 * (unterminated, repeated, nested, reversed, or a marker not alone on its line). A malformed file is never edited.
 */
export function findCodexBlock(input) {
  const text = Buffer.isBuffer(input) ? bytesView(input) : input;
  let offset = text.startsWith(BOM) ? BOM.length : 0;
  const begins = [];
  const ends = [];
  let stray = false;
  for (const line of text.slice(offset).split('\n')) {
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

/** CRLF when the file has more CRLF than bare LF line ends, else LF (an empty file or one line is LF). */
const dominantEol = (text) => ((text.match(/\r\n/g) ?? []).length > (text.match(/(?<!\r)\n/g) ?? []).length ? '\r\n' : '\n');

/**
 * The bytes of `buf` with the managed block replaced by `block` (written in the file's own line ending), or appended last after one blank
 * line when there is none yet. Bytes outside the block are copied, never re-encoded. `created` marks a file aik is creating; an existing
 * mark is carried over. Throws on a malformed file: callers check the state first and refuse.
 */
export function withCodexBlock(buf, block, { created = false } = {}) {
  const text = bytesView(buf);
  const found = findCodexBlock(text);
  if (found.kind === 'malformed') throw new Error('Engine bug: asked to edit a file whose aik markers are malformed');
  const eol = dominantEol(text);
  const carried = found.kind === 'block' && text.slice(found.start, found.end).includes(CODEX_CREATED);
  let blockText = block;
  if (created || carried) blockText = blockText.replace('\n', `\n${CODEX_CREATED}\n`);
  const blockBuf = Buffer.from(eol === '\n' ? blockText : blockText.replaceAll('\n', eol), 'utf8');
  if (found.kind === 'block') return Buffer.concat([buf.subarray(0, found.start), blockBuf, buf.subarray(found.end)]);
  if (buf.length === 0 || text === BOM) return Buffer.concat([buf, blockBuf]);
  return Buffer.concat([buf, Buffer.from(text.endsWith('\n') ? eol : eol + eol, 'latin1'), blockBuf]);
}

/** `buf` without the managed block (the one blank line install put before a block at the end of the file goes with it), and whether aik created the file. */
export function stripCodexBlock(buf) {
  const text = bytesView(buf);
  const found = findCodexBlock(text);
  if (found.kind !== 'block') return { rest: buf, created: false };
  const created = text.slice(found.start, found.end).includes(CODEX_CREATED);
  let before = buf.subarray(0, found.start);
  const after = buf.subarray(found.end);
  if (after.length === 0) {
    const b = bytesView(before);
    if (/\r?\n\r?\n$/.test(b)) before = before.subarray(0, before.length - (b.endsWith('\r\n') ? 2 : 1));
  }
  return { rest: Buffer.concat([before, after]), created };
}

/** 'empty' | 'nonempty' | 'unreadable' for AGENTS.override.md (a symlink is followed, as Codex would). Unreadable counts as in force. */
function overrideState(file) {
  try { return fs.statSync(file).size > 0 ? 'nonempty' : 'empty'; } catch (e) {
    return e.code === 'ENOENT' || e.code === 'ENOTDIR' ? 'empty' : 'unreadable';
  }
}

/** Read Codex's AGENTS.md as bytes: { kind: 'absent' } | { kind: 'foreign', reason } | { kind: 'ok', buf }. */
function readAgents(file) {
  let st;
  try { st = fs.lstatSync(file); } catch { return { kind: 'absent' }; }
  if (!st.isFile()) return { kind: 'foreign', reason: 'is a symlink or not a regular file' };
  if (st.nlink > 1) return { kind: 'foreign', reason: 'is a hard link (another name points at the same file, and a rewrite would silently unlink it)' };
  try { return { kind: 'ok', buf: fs.readFileSync(file) }; } catch (e) { return { kind: 'foreign', reason: `cannot be read (${e.code ?? 'error'})` }; }
}

const MALFORMED = 'has an aik marker that is unterminated, repeated, nested or not alone on its line';

/**
 * The state of Codex's global file for the rule: { state, file, buf?, reason? } where state is 'overridden' (a non-empty or unreadable
 * AGENTS.override.md makes Codex ignore AGENTS.md), 'absent', 'none' (the user's file has no aik block), 'ours' (one valid block) or
 * 'foreign' (a symlink, a hard link, an unreadable file, or markers we will not edit around).
 */
export function codexFileState(codexDir) {
  const file = path.join(codexDir, 'AGENTS.md');
  const over = overrideState(path.join(codexDir, 'AGENTS.override.md'));
  if (over !== 'empty') return { state: 'overridden', file, reason: over === 'unreadable' ? 'exists but cannot be read (permission or link problem), so aik treats it as in force' : undefined };
  const r = readAgents(file);
  if (r.kind === 'absent') return { state: 'absent', file };
  if (r.kind === 'foreign') return { state: 'foreign', file, reason: r.reason };
  const found = findCodexBlock(r.buf);
  if (found.kind === 'malformed') return { state: 'foreign', file, buf: r.buf, reason: MALFORMED };
  return { state: found.kind === 'block' ? 'ours' : 'none', file, buf: r.buf };
}

/** The folder of the nearest git repository at or above `dir`, or null. */
function gitRootOf(dir) {
  for (let d = path.resolve(dir); ; d = path.dirname(d)) {
    if (fs.existsSync(path.join(d, '.git'))) return d;
    if (path.dirname(d) === d) return null;
  }
}

// ---- targets ----------------------------------------------------------------------------------------------------------------

const isDir = (p) => { try { return fs.statSync(p).isDirectory(); } catch { return false; } };
const defaultCodexDir = () => codexHome();

function targetsFor({ cursorDir, claudeDir, codexDir, geminiDir }) {
  const claudeHome = path.dirname(claudeDir);
  const geminiHome = path.dirname(path.dirname(geminiDir));
  const codexUsable = typeof codexDir === 'string';
  const codexLabel = codexUsable ? (codexDir === path.join(os.homedir(), '.codex') ? '~/.codex' : shown(codexDir)) : '';
  return [
    { target: 'cursor', file: path.join(cursorDir, `${RULE_NAME}.mdc`), enabled: true, home: '~/.cursor' },
    { target: 'claude', file: path.join(claudeDir, `${RULE_NAME}.md`), enabled: isDir(claudeHome), home: '~/.claude' },
    {
      target: 'codex',
      file: codexUsable ? path.join(codexDir, 'AGENTS.md') : undefined,
      enabled: codexUsable && isDir(codexDir),
      home: codexLabel,
      skipReason: codexUsable ? undefined : 'CODEX_HOME is not an absolute path, so it is ignored',
      dir: codexDir,
    },
    { target: 'antigravity', file: path.join(geminiDir, `${RULE_NAME}.md`), enabled: isDir(geminiHome), home: '~/.gemini' },
  ];
}

/** Remove only what sits at `target` (symlink removed, not followed; non-empty real directory left). Returns { ok: true } or { ok: false, reason }. */
export function clearRuleInstallPath(target) {
  let st;
  try { st = fs.lstatSync(target); } catch { return { ok: true }; }
  if (st.isSymbolicLink()) {
    fs.rmSync(target);
    return { ok: true };
  }
  if (st.isDirectory()) {
    if (fs.readdirSync(target).length > 0) return { ok: false, reason: 'is a non-empty directory, so it was left alone' };
    fs.rmdirSync(target);
    return { ok: true };
  }
  if (st.isFile()) {
    fs.rmSync(target);
    return { ok: true };
  }
  return { ok: false, reason: 'is not a file, symlink or empty directory' };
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
 * @returns {{ target: string, file?: string, action: 'installed' | 'updated' | 'unchanged' | 'foreign' | 'skipped' | 'overridden' | 'too-large', home?: string, reason?: string, gitRoot?: string }[]}
 */
function finishRuleAction(action, { force, replacedForeign = false } = {}) {
  if (replacedForeign && (action === 'installed' || action === 'updated')) return 'forced';
  if (action === 'unchanged' && force) return 'forced';
  if (action === 'updated' && force) return 'forced';
  return action;
}

export function installGlobalRules({ engineRoot = ENGINE_ROOT, dryRun = false, force = false, ...dirs } = {}) {
  const rows = [];
  for (const t of targetsFor(withDefaults(dirs))) {
    if (!t.enabled) { rows.push({ target: t.target, file: t.file, action: 'skipped', home: t.home, reason: t.skipReason }); continue; }
    const text = renderRule(t.target, engineRoot);
    if (t.target === 'codex') { rows.push(installCodex(t, text, dryRun, force)); continue; }
    let state = ruleFileState(t.file);
    let replacedForeign = false;
    if (state === 'foreign' && force) {
      if (dryRun) { rows.push({ target: t.target, file: t.file, action: 'forced' }); continue; }
      const cleared = clearRuleInstallPath(t.file);
      if (!cleared.ok) { rows.push({ target: t.target, file: t.file, action: 'foreign', reason: cleared.reason }); continue; }
      replacedForeign = true;
      state = 'absent';
    }
    let action;
    if (state === 'foreign') action = 'foreign';
    else if (state === 'ours' && fs.readFileSync(t.file, 'utf8') === text) action = 'unchanged';
    else action = state === 'ours' ? 'updated' : 'installed';
    const out = finishRuleAction(action, { force, replacedForeign });
    if (!dryRun && out !== 'unchanged' && out !== 'foreign' && out !== 'skipped') writeAtomic(t.file, text);
    rows.push({ target: t.target, file: t.file, action: out });
  }
  return rows;
}

function installCodex(t, block, dryRun, force) {
  const s = codexFileState(t.dir);
  const row = (action, extra = {}) => ({ target: 'codex', file: s.file, action, ...extra });
  if (s.state === 'overridden') return row('overridden', { overrideFile: path.join(t.dir, 'AGENTS.override.md'), reason: s.reason });
  if (s.state === 'foreign') return row('foreign', { reason: s.reason });
  const current = s.buf ?? Buffer.alloc(0);
  const next = withCodexBlock(current, block, { created: s.state === 'absent' });
  if (next.length > CODEX_MAX_BYTES) return row('too-large', { reason: tooLargeReason(s.file, next.length) });
  const gitRoot = gitRootOf(t.dir) ?? undefined;
  const same = s.state === 'ours' && next.equals(current);
  const raw = same ? 'unchanged' : (s.state === 'ours' ? 'updated' : 'installed');
  const action = finishRuleAction(raw, { force });
  if (!dryRun && !['unchanged', 'foreign', 'overridden', 'too-large'].includes(action)) writeAtomic(s.file, next);
  return row(action, { gitRoot });
}

const tooLargeReason = (file, size) => `${shown(file)} would be ${size} bytes with the aik block, over the ${CODEX_MAX_BYTES / 1024} KiB limit aik keeps (Codex stops at 32 KiB combined with project files), so nothing was written`;

/** Remove what is ours: whole files for Cursor, Claude Code and Antigravity, only the block for Codex. A file that is not ours stays. @returns {{ target: string, file: string, action: 'removed' | 'foreign' | 'absent' }[]} */
export function removeGlobalRules({ dryRun = false, ...dirs } = {}) {
  return targetsFor(withDefaults(dirs)).map((t) => {
    if (t.target === 'codex') return removeCodex(t, dryRun);
    const state = ruleFileState(t.file);
    if (state === 'ours' && !dryRun) fs.rmSync(t.file);
    return { target: t.target, file: t.file, action: state === 'ours' ? 'removed' : state };
  });
}

/** Remove aik's marked block from the Codex AGENTS.md in `codexDir` and nothing else (what `aik uninstall` applies for a planned Codex row). */
export function removeCodexRule(codexDir) {
  return removeCodex({ target: 'codex', file: path.join(codexDir, 'AGENTS.md'), dir: codexDir }, false);
}

function removeCodex(t, dryRun) {
  const file = t.file;
  if (typeof t.dir !== 'string') return { target: 'codex', file, action: 'absent' };
  const r = readAgents(file);
  if (r.kind === 'absent') return { target: 'codex', file, action: 'absent' };
  if (r.kind === 'foreign') return { target: 'codex', file, action: 'foreign', reason: r.reason };
  const found = findCodexBlock(r.buf);
  if (found.kind === 'malformed') return { target: 'codex', file, action: 'foreign', reason: MALFORMED };
  if (found.kind === 'none') return { target: 'codex', file, action: 'absent' };
  const { rest, created } = stripCodexBlock(r.buf);
  if (!dryRun) { if (rest.length === 0 && created) fs.rmSync(file); else writeAtomic(file, rest); }
  return { target: 'codex', file, action: 'removed' };
}

/**
 * What is installed, read only: for each target 'current' | 'outdated' | 'absent' | 'foreign', 'skipped' when the tool's folder does not
 * exist, and for Codex 'overridden' when a non-empty AGENTS.override.md makes Codex ignore AGENTS.md, and 'too-large' when the block would take AGENTS.md past 24 KiB.
 */
export function globalRuleStatus({ engineRoot = ENGINE_ROOT, ...dirs } = {}) {
  const out = {};
  for (const t of targetsFor(withDefaults(dirs))) {
    if (t.target === 'codex') {
      if (!t.enabled) { out.codex = 'skipped'; continue; }
      const s = codexFileState(t.dir);
      if (s.state === 'ours' || s.state === 'none') {
        const next = withCodexBlock(s.buf, renderRule('codex', engineRoot));
        if (next.length > CODEX_MAX_BYTES) out.codex = 'too-large';
        else out.codex = s.state === 'none' ? 'absent' : next.equals(s.buf) ? 'current' : 'outdated';
      } else out.codex = s.state;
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
const skipped = (r) => (r.reason ? `skipped (${r.reason})` : `skipped (no ${r.home} folder)`);
const foreignWord = (r) => (r.target === 'codex' ? 'left alone (AGENTS.md has markers or a link aik will not edit around)' : 'left alone (not an aik file)');
const overriddenWord = 'overridden (a non-empty AGENTS.override.md wins, so nothing was written)';
const tooLargeWord = `left alone (AGENTS.md would pass ${CODEX_MAX_BYTES / 1024} KiB)`;

/** The one-line summary `aik update` and `aik init` print for a set of rows, a note for each file left alone, and the paths written. */
export function summarizeRuleRows(rows, { check = false } = {}) {
  const word = (r) => {
    if (r.action === 'skipped') return skipped(r);
    if (r.action === 'foreign') return foreignWord(r);
    if (r.action === 'overridden') return overriddenWord;
    if (r.action === 'too-large') return tooLargeWord;
    if (r.action === 'unchanged') return 'already current';
    if (r.action === 'forced') return check ? 'would be forced' : 'forced';
    if (r.action === 'would be installed') return 'would be installed';
    if (r.action === 'would be refreshed') return 'would be refreshed';
    if (r.action === 'installed') return check ? 'would be installed' : 'installed';
    return check ? 'would be refreshed' : 'refreshed';
  };
  const line = rows.map((r) => `${LABEL[r.target]} ${word(r)}`).join('; ');
  const notes = [];
  for (const r of rows) {
    if (r.action === 'foreign') notes.push(r.target === 'codex' ? `${shown(r.file)} ${r.reason}, so it was left alone` : `${shown(r.file)} exists and is not the aik rule, so it was left alone`);
    if (r.action === 'overridden') notes.push(`${shown(r.overrideFile)} ${r.reason ?? 'exists and is not empty'}, so Codex ignores ${shown(r.file)} and the rule was not written for Codex. Empty or rename it, then run \`aik update\``);
    if (r.action === 'too-large') notes.push(r.reason);
    if (r.gitRoot) notes.push(`${shown(r.file)} is inside the git repository at ${shown(r.gitRoot)}, so the aik block may be committed with it`);
  }
  const written = check ? [] : rows.filter((r) => r.action === 'installed' || r.action === 'updated' || r.action === 'forced').map((r) => shown(r.file));
  return { line, notes, written };
}

/** Absolute `.md` paths cited in backticks in rule text (the read-order table in the installed rule). */
export function citedMdPaths(text) {
  return [...new Set([...text.matchAll(/`(\/[^`]+\.md)`/g)].map((m) => m[1]))];
}

function readInstalledRuleText(target, opts) {
  const t = targetsFor(withDefaults(opts)).find((x) => x.target === target);
  if (!t) return null;
  if (target === 'codex') {
    if (typeof t.dir !== 'string' || !isDir(t.dir)) return null;
    const s = codexFileState(t.dir);
    if (s.state !== 'ours' || !s.buf) return null;
    const text = bytesView(s.buf);
    const found = findCodexBlock(text);
    if (found.kind !== 'block') return null;
    return text.slice(found.start, found.end);
  }
  if (ruleFileState(t.file) !== 'ours') return null;
  return fs.readFileSync(t.file, 'utf8');
}

function playbookPathDoctorChecks(opts, engineRoot) {
  const checks = [];
  const missing = new Set();
  try {
    for (const p of citedMdPaths(renderRule('cursor', engineRoot))) {
      if (!fs.existsSync(p)) missing.add(p);
    }
  } catch (e) {
    checks.push({ level: 'fail', msg: `the professional-work rule in the engine is broken (${String(e.message).split('\n')[0]}). Run \`aik update\`` });
    return checks;
  }
  for (const target of TARGETS) {
    const text = readInstalledRuleText(target, opts);
    if (!text) continue;
    for (const p of citedMdPaths(text)) {
      if (!fs.existsSync(p)) missing.add(p);
    }
  }
  for (const p of [...missing].sort()) {
    checks.push({ level: 'fail', msg: `the professional-work rule cites a missing file: ${shown(p)}. Run \`aik update\`` });
  }
  return checks;
}

/** The checks `aik doctor` adds for the rule. A failure to read the state becomes one warning, never an exception. */
export function ruleDoctorChecks(opts = {}) {
  try {
    const engineRoot = opts.engineRoot ?? ENGINE_ROOT;
    const rule = globalRuleStatus({ ...opts, engineRoot });
    const dirs = withDefaults(opts);
    const checks = [];
    for (const target of TARGETS) {
      const label = LABEL[target];
      const state = rule[target];
      const t = targetsFor(dirs).find((x) => x.target === target);
      if (state === 'current') {
        checks.push({ level: 'ok', msg: `the professional-work rule is current for ${label}` });
      } else if (state === 'outdated') {
        checks.push({ level: 'warn', msg: `the professional-work rule is out of date for ${label}. Run \`aik update\` to refresh it` });
      } else if (state === 'absent') {
        checks.push({ level: 'warn', msg: `the professional-work rule is not installed for ${label}. Run \`aik update\` to install it` });
      } else if (state === 'skipped') {
        const where = t?.skipReason ? `skipped (${t.skipReason})` : `skipped (no ${t?.home ?? label} folder)`;
        checks.push({ level: 'info', msg: `the professional-work rule is ${where} for ${label}: start ${label} once, then run \`aik update\`` });
      } else if (state === 'foreign') {
        if (target === 'cursor') checks.push({ level: 'warn', msg: 'the professional-work rule file in ~/.cursor/rules is not the aik one, so it was left alone. Rename or remove it, then run `aik update`' });
        else if (target === 'codex') checks.push({ level: 'warn', msg: `the professional-work rule for ${label} is not the aik one (AGENTS.md has markers or a link aik will not edit around), so it was left alone. Fix or remove it, then run \`aik update\`` });
        else checks.push({ level: 'warn', msg: `the professional-work rule file for ${label} is not the aik one, so it was left alone. Rename or remove it, then run \`aik update\`` });
      } else if (state === 'overridden') {
        checks.push({ level: 'warn', msg: 'a non-empty AGENTS.override.md in the Codex home makes Codex ignore AGENTS.md, so the professional-work rule is not loaded by Codex. Empty or rename that file, then run `aik update`' });
      } else if (state === 'too-large') {
        checks.push({ level: 'warn', msg: `adding the professional-work block would take the Codex AGENTS.md past ${CODEX_MAX_BYTES / 1024} KiB (Codex stops at 32 KiB combined with project files), so it was not written. Shorten that file, then run \`aik update\`` });
      }
    }
    checks.push(...playbookPathDoctorChecks(opts, engineRoot));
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
  for (const r of rows) console.log(`rule=${r.target} action=${r.action} file=${r.file ?? ''}`);
  return 0;
}

if (isMain(import.meta.url)) {
  try { process.exit(main(process.argv.slice(2))); } catch (e) { console.error(`aik: ${e.message}`); process.exit(1); }
}
