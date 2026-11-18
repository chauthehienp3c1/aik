// The machine-wide professional-work rule: one always-applied rule that tells the model how to understand a request, scale an answer,
// avoid invention and false completion, and which playbook to read for engineering documents, code review and design-and-build work.
//
// Source: global/rules/aik-professional-work.md (carries the marker and a {{standards_dir}} token). The standard, playbooks and samples
// it points to (global/standards/professional-work/) stay in the installed engine; the installed rule carries their absolute path.
//
// Two copies, one text:
//   - Cursor:      ~/.cursor/rules/aik-professional-work.mdc   with `alwaysApply: true` frontmatter; always written.
//   - Claude Code: ~/.claude/rules/aik-professional-work.md    plain Markdown (no `paths` frontmatter, so Claude Code loads it at
//                  launch); written only when ~/.claude already exists, so aik never creates a Claude Code setup by itself.
//
// Ownership: a file is ours only if it is a regular file that carries the marker. Install and refresh write only such files (or an
// absent one); a file that is not ours, including a symlink, is left alone and reported. Writes are atomic (temp file, then rename),
// so a second run changes nothing. Used by `aik update`, `aik init` and install.sh (`node src/globalrules.mjs apply`).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { isMain } from '../engine/scripts/lib/fs-safe.mjs';
import { ENGINE_ROOT } from './managed.mjs';
import { RULE_MARKER, RULE_NAME, globalRulesDir, claudeRulesDir } from './home.mjs';

const SOURCE = ['global', 'rules', `${RULE_NAME}.md`];
const STANDARDS = ['global', 'standards', 'professional-work'];
const CURSOR_FRONTMATTER = [
  '---',
  'description: Professional work standard. How to understand a request, scale the answer, avoid invention and false completion, and which aik playbook to read for engineering documents, code review and design-and-build work.',
  'alwaysApply: true',
  '---',
  '',
].join('\n');

/** The absolute folder of the standard, playbooks and samples inside the engine at `engineRoot`. */
export const standardsDir = (engineRoot = ENGINE_ROOT) => path.join(engineRoot, ...STANDARDS);

/** The text of the rule for one target (`cursor` or `claude`), with the standards path filled in. */
export function renderRule(target, engineRoot = ENGINE_ROOT) {
  if (target !== 'cursor' && target !== 'claude') throw new Error(`Engine bug: unknown rule target ${target}`);
  const dir = standardsDir(engineRoot);
  if (!fs.existsSync(path.join(dir, 'standard.md'))) throw new Error(`Engine bug: ${dir} has no standard.md`);
  const body = fs.readFileSync(path.join(engineRoot, ...SOURCE), 'utf8').replaceAll('{{standards_dir}}', () => dir);
  if (/\{\{[a-z_]+\}\}/.test(body)) throw new Error('Engine bug: the global rule has a token this generator does not fill');
  if (!body.includes(RULE_MARKER)) throw new Error('Engine bug: the global rule lacks its marker');
  return target === 'cursor' ? CURSOR_FRONTMATTER + body : body;
}

/** 'absent' | 'ours' | 'foreign'. Only a regular, non-symlink file that carries the marker is ours. */
export function ruleFileState(file) {
  let st;
  try { st = fs.lstatSync(file); } catch { return 'absent'; }
  if (!st.isFile()) return 'foreign';
  return fs.readFileSync(file, 'utf8').includes(RULE_MARKER) ? 'ours' : 'foreign';
}

function targetsFor({ cursorDir, claudeDir }) {
  const claudeHome = path.dirname(claudeDir);
  return [
    { target: 'cursor', file: path.join(cursorDir, `${RULE_NAME}.mdc`), enabled: true },
    { target: 'claude', file: path.join(claudeDir, `${RULE_NAME}.md`), enabled: fs.existsSync(claudeHome) && fs.statSync(claudeHome).isDirectory() },
  ];
}

/** Write through a temp file and rename; the temp file is removed if anything fails, so no `.tmp` is left behind. */
export function writeAtomic(file, text) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  try {
    fs.writeFileSync(tmp, text);
    fs.renameSync(tmp, file);
  } catch (e) {
    fs.rmSync(tmp, { force: true });
    throw e;
  }
}

/**
 * Install or refresh the rule. With `dryRun` nothing is written and the rows say what would happen.
 * @returns {{ target: 'cursor' | 'claude', file: string, action: 'installed' | 'updated' | 'unchanged' | 'foreign' | 'skipped' }[]}
 */
export function installGlobalRules({ engineRoot = ENGINE_ROOT, cursorDir = globalRulesDir(), claudeDir = claudeRulesDir(), dryRun = false } = {}) {
  const rows = [];
  for (const t of targetsFor({ cursorDir, claudeDir })) {
    if (!t.enabled) { rows.push({ target: t.target, file: t.file, action: 'skipped' }); continue; }
    const text = renderRule(t.target, engineRoot);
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

/** Remove the rule files of ours; a file that is not ours stays. @returns {{ target: string, file: string, action: 'removed' | 'foreign' | 'absent' }[]} */
export function removeGlobalRules({ cursorDir = globalRulesDir(), claudeDir = claudeRulesDir(), dryRun = false } = {}) {
  return targetsFor({ cursorDir, claudeDir }).map((t) => {
    const state = ruleFileState(t.file);
    if (state === 'ours' && !dryRun) fs.rmSync(t.file);
    return { target: t.target, file: t.file, action: state === 'ours' ? 'removed' : state };
  });
}

/**
 * What is installed, read only: for each target 'current' | 'outdated' | 'absent' | 'foreign', and for Claude Code also 'skipped'
 * when ~/.claude does not exist.
 */
export function globalRuleStatus({ engineRoot = ENGINE_ROOT, cursorDir = globalRulesDir(), claudeDir = claudeRulesDir() } = {}) {
  const out = {};
  for (const t of targetsFor({ cursorDir, claudeDir })) {
    const state = ruleFileState(t.file);
    if (state === 'ours') out[t.target] = fs.readFileSync(t.file, 'utf8') === renderRule(t.target, engineRoot) ? 'current' : 'outdated';
    else if (state === 'absent' && !t.enabled) out[t.target] = 'skipped';
    else out[t.target] = state;
  }
  return out;
}

const shown = (file) => (file.startsWith(os.homedir() + path.sep) ? `~${file.slice(os.homedir().length)}` : file);
const LABEL = { cursor: 'Cursor', claude: 'Claude Code' };
const WORDS = {
  write: { installed: 'installed', updated: 'refreshed', unchanged: 'already current', skipped: 'skipped (no ~/.claude folder)', foreign: 'left alone (not an aik file)' },
  check: { installed: 'would be installed', updated: 'would be refreshed', unchanged: 'already current', skipped: 'skipped (no ~/.claude folder)', foreign: 'left alone (not an aik file)' },
};

/** The one-line summary `aik update` and `aik init` print for a set of rows, a note for each file left alone, and the paths written. */
export function summarizeRuleRows(rows, { check = false } = {}) {
  const words = check ? WORDS.check : WORDS.write;
  const line = rows.map((r) => `${LABEL[r.target]} ${words[r.action]}`).join('; ');
  const notes = rows.filter((r) => r.action === 'foreign').map((r) => `${shown(r.file)} exists and is not the aik rule, so it was left alone`);
  const written = check ? [] : rows.filter((r) => r.action === 'installed' || r.action === 'updated').map((r) => shown(r.file));
  return { line, notes, written };
}

/** The checks `aik doctor` adds for the rule. A failure to read the state becomes one warning, never an exception. */
export function ruleDoctorChecks(opts = {}) {
  try {
    const rule = globalRuleStatus(opts);
    const checks = [];
    if (rule.cursor === 'current') checks.push({ level: 'ok', msg: `the professional-work rule is installed${rule.claude === 'current' ? ' for Cursor and Claude Code' : ' for Cursor'}` });
    else if (rule.cursor === 'foreign') checks.push({ level: 'warn', msg: 'the professional-work rule file in ~/.cursor/rules is not the aik one, so it was left alone. Rename or remove it, then run `aik update`' });
    else checks.push({ level: 'warn', msg: `the professional-work rule is ${rule.cursor === 'outdated' ? 'out of date' : 'not installed'} for Cursor. Run \`aik update\` (or the installer) to ${rule.cursor === 'outdated' ? 'refresh' : 'install'} it` });
    if (rule.claude === 'outdated' || rule.claude === 'absent') checks.push({ level: 'warn', msg: `the professional-work rule is ${rule.claude === 'outdated' ? 'out of date' : 'not installed'} for Claude Code. Run \`aik update\` to ${rule.claude === 'outdated' ? 'refresh' : 'install'} it` });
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
