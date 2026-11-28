// The machine-wide agent skills: the `/aik` front door and one thin router per verb (`/aik-ask`, `/aik-onboard`, ...).
//
// Each router is generated from ONE template (global/router.template.md) plus the `description` and
// `disable-model-invocation` lines of the real skill in engine/skills/aik-<verb>/SKILL.md, so what each tool shows in
// autocomplete stays accurate and nothing is hand-maintained nineteen times. A router only finds the workspace
// (`aik resolve`) and sends the agent to the workspace's own copy of the instructions, `.aik/skills/<verb>/SKILL.md`.
//
// One set of skills, four registrations (matching src/globalrules.mjs — aik never creates a Claude Code, Codex or Antigravity setup by itself):
//   - Cursor:       ~/.cursor/skills/aik(-<verb>)/SKILL.md        always written.
//   - Claude Code:  ~/.claude/skills/aik(-<verb>)/SKILL.md        only when ~/.claude exists.
//   - Codex:        ~/.agents/skills/aik(-<verb>)/SKILL.md        only when $CODEX_HOME (default ~/.codex) exists.
//   - Antigravity:  ~/.gemini/config/skills/aik(-<verb>)/SKILL.md only when ~/.gemini exists.
//
// Ownership: a folder under a skills directory is ours only if it holds just SKILL.md and that file carries the marker.
// Install and refresh write only such folders; a folder that is not ours is left alone, and a router folder of ours whose
// verb this engine no longer has is removed. Used by `aik update`, `aik init` and install.sh (`node src/globalskills.mjs apply`).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { isMain } from '../engine/scripts/lib/fs-safe.mjs';
import { ENGINE_ROOT } from './managed.mjs';
import { SKILL_MARKER, globalSkillsDir, claudeSkillsDir, codexSkillsDir, codexHome, geminiSkillsDir, globalSkillState, installGlobalSkill } from './home.mjs';

export const SKILL_TARGETS = ['cursor', 'claude', 'codex', 'antigravity'];
const LABEL = { cursor: 'Cursor', claude: 'Claude Code', codex: 'Codex', antigravity: 'Antigravity' };
const isDir = (p) => { try { return fs.statSync(p).isDirectory(); } catch { return false; } };
const shown = (file) => (file.startsWith(os.homedir() + path.sep) ? `~${file.slice(os.homedir().length)}` : file);

const TEMPLATE = ['global', 'router.template.md'];

/** The verbs that have a skill in this engine (`ask`, `brief`, ...), sorted. */
export function skillVerbs(engineRoot = ENGINE_ROOT) {
  const dir = path.join(engineRoot, 'engine', 'skills');
  return fs.readdirSync(dir, { withFileTypes: true })
    .filter((e) => e.isDirectory() && /^aik-[a-z0-9-]+$/.test(e.name) && fs.existsSync(path.join(dir, e.name, 'SKILL.md')))
    .map((e) => e.name.slice(4))
    .sort();
}

/** The raw `description:` line and the `disable-model-invocation:` line (or '') of the real skill's frontmatter. */
function frontmatterLines(engineRoot, verb) {
  const text = fs.readFileSync(path.join(engineRoot, 'engine', 'skills', `aik-${verb}`, 'SKILL.md'), 'utf8').replace(/\r\n?/g, '\n');
  const block = /^---\n([\s\S]*?)\n---\n/.exec(text);
  if (!block) throw new Error(`Engine bug: engine/skills/aik-${verb}/SKILL.md has no frontmatter`);
  const description = /^description:.*$/m.exec(block[1]);
  if (!description) throw new Error(`Engine bug: engine/skills/aik-${verb}/SKILL.md has no description`);
  const disable = /^disable-model-invocation:.*$/m.exec(block[1]);
  return { description: description[0], disable: disable ? `${disable[0]}\n` : '' };
}

/** The text of the router skill for one verb. */
export function renderRouter(verb, engineRoot = ENGINE_ROOT) {
  const template = fs.readFileSync(path.join(engineRoot, ...TEMPLATE), 'utf8');
  const { description, disable } = frontmatterLines(engineRoot, verb);
  const out = template.replaceAll('{{verb}}', verb).replace('{{description_line}}', () => description).replace('{{disable_line}}', () => disable);
  if (/\{\{[a-z_]+\}\}/.test(out)) throw new Error('Engine bug: the router template has a token this generator does not fill');
  if (!out.includes(SKILL_MARKER)) throw new Error('Engine bug: the router template lacks its marker');
  return out;
}

function clearSkillInstallDir(dir) {
  let st;
  try { st = fs.lstatSync(dir); } catch { return { ok: true }; }
  if (st.isSymbolicLink()) {
    fs.rmSync(dir);
    return { ok: true };
  }
  if (st.isDirectory()) {
    fs.rmSync(dir, { recursive: true });
    return { ok: true };
  }
  return { ok: false, reason: 'is not a folder or symlink' };
}

function finishSkillAction(action, { force, replacedForeign = false } = {}) {
  if (replacedForeign && (action === 'installed' || action === 'updated')) return 'forced';
  if (action === 'unchanged' && force) return 'forced';
  if (action === 'updated' && force) return 'forced';
  return action;
}

function writeSkill(dir, text, { dryRun = false, force = false } = {}) {
  let state = globalSkillState(dir);
  let replacedForeign = false;
  if (state === 'foreign' && force) {
    if (dryRun) return 'forced';
    const cleared = clearSkillInstallDir(dir);
    if (!cleared.ok) return 'foreign';
    replacedForeign = true;
    state = 'absent';
  }
  if (state === 'foreign') return 'foreign';
  const dest = path.join(dir, 'SKILL.md');
  const same = state === 'ours' && fs.readFileSync(dest, 'utf8') === text;
  const raw = same ? 'unchanged' : (state === 'ours' ? 'updated' : 'installed');
  const action = finishSkillAction(raw, { force, replacedForeign });
  if (dryRun) return action;
  if (action === 'installed' || action === 'updated' || action === 'forced') {
    fs.mkdirSync(dir, { recursive: true });
    const tmp = `${dest}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, text);
    fs.renameSync(tmp, dest);
  }
  return action;
}

/**
 * Install or refresh the front door and the per-verb routers; remove routers of ours that this engine no longer has.
 * @returns {{ name: string, action: 'installed' | 'updated' | 'unchanged' | 'foreign' | 'removed' }[]} one row per folder looked at, `aik` first
 */
export function installGlobalSkills({ engineRoot = ENGINE_ROOT, skillsDir = globalSkillsDir(), dryRun = false, force = false } = {}) {
  const opts = { dryRun, force };
  const rows = [{ name: 'aik', action: installGlobalSkill(engineRoot, path.join(skillsDir, 'aik'), opts) }];
  const verbs = skillVerbs(engineRoot);
  for (const verb of verbs) {
    rows.push({ name: `aik-${verb}`, action: writeSkill(path.join(skillsDir, `aik-${verb}`), renderRouter(verb, engineRoot), opts) });
  }
  let existing = [];
  try { existing = fs.readdirSync(skillsDir); } catch { /* no skills folder yet */ }
  for (const name of existing.sort()) {
    if (!/^aik-[a-z0-9-]+$/.test(name) || verbs.includes(name.slice(4))) continue;
    const dir = path.join(skillsDir, name);
    if (globalSkillState(dir) !== 'ours') continue;
    if (!dryRun) fs.rmSync(dir, { recursive: true });
    rows.push({ name, action: 'removed' });
  }
  return rows;
}

/** Remove every skill folder of ours (`aik` and `aik-*`); folders that are not ours stay. Returns the names removed. */
export function removeGlobalSkills({ skillsDir = globalSkillsDir() } = {}) {
  let existing = [];
  try { existing = fs.readdirSync(skillsDir); } catch { return []; }
  const removed = [];
  for (const name of existing.sort()) {
    if (name !== 'aik' && !/^aik-[a-z0-9-]+$/.test(name)) continue;
    const dir = path.join(skillsDir, name);
    if (globalSkillState(dir) !== 'ours') continue;
    fs.rmSync(dir, { recursive: true });
    removed.push(name);
  }
  return removed;
}

/** What is installed: { installed: names that are ours, missing: verbs with no router of ours, foreign: names that are not ours }. Reads only. */
export function globalSkillStatus({ engineRoot = ENGINE_ROOT, skillsDir = globalSkillsDir() } = {}) {
  const wanted = ['aik', ...skillVerbs(engineRoot).map((v) => `aik-${v}`)];
  const installed = [];
  const missing = [];
  const foreign = [];
  for (const name of wanted) {
    const s = globalSkillState(path.join(skillsDir, name));
    if (s === 'ours') installed.push(name); else if (s === 'foreign') foreign.push(name); else missing.push(name);
  }
  return { installed, missing, foreign };
}

/** The one-line summary update and the installer print for a set of rows. */
export function summarizeRows(rows) {
  const by = (a) => rows.filter((r) => r.action === a).map((r) => `/${r.name}`);
  const parts = [];
  for (const [action, label] of [['installed', 'installed'], ['updated', 'updated'], ['forced', 'forced'], ['removed', 'removed']]) if (by(action).length) parts.push(`${label}: ${by(action).join(' ')}`);
  const unchanged = rows.filter((r) => r.action === 'unchanged').length;
  if (unchanged) parts.push(`${unchanged} already current`);
  const notes = rows.filter((r) => r.action === 'foreign').map((r) => `${r.name} exists and is not the aik skill, so it was left alone (/${r.name} will not be available)`);
  return { line: parts.join('; ') || 'nothing to do', notes };
}

function withSkillDefaults(o = {}) {
  return {
    cursorDir: o.cursorDir ?? globalSkillsDir(),
    claudeDir: o.claudeDir ?? claudeSkillsDir(),
    codexDir: o.codexDir ?? codexSkillsDir(),
    codexHomeDir: o.codexHomeDir === undefined ? codexHome() : o.codexHomeDir,
    geminiDir: o.geminiDir ?? geminiSkillsDir(),
  };
}

function skillTargetsFor({ cursorDir, claudeDir, codexDir, codexHomeDir, geminiDir }) {
  const claudeHome = path.dirname(claudeDir);
  const geminiHome = path.dirname(path.dirname(geminiDir));
  const codexUsable = typeof codexHomeDir === 'string';
  const codexLabel = codexUsable ? (codexHomeDir === path.join(os.homedir(), '.codex') ? '~/.codex' : shown(codexHomeDir)) : '';
  return [
    { target: 'cursor', dir: cursorDir, enabled: true, home: '~/.cursor' },
    { target: 'claude', dir: claudeDir, enabled: isDir(claudeHome), home: '~/.claude' },
    {
      target: 'codex',
      dir: codexUsable ? codexDir : undefined,
      enabled: codexUsable && isDir(codexHomeDir),
      home: codexLabel,
      skipReason: codexUsable ? undefined : 'CODEX_HOME is not an absolute path, so it is ignored',
    },
    { target: 'antigravity', dir: geminiDir, enabled: isDir(geminiHome), home: '~/.gemini' },
  ];
}

/**
 * Install or refresh the machine-wide skills for every detected agent tool (Cursor always; Claude Code, Codex and Antigravity
 * only when their home folder already exists).
 */
export function installAllGlobalSkills({ engineRoot = ENGINE_ROOT, dryRun = false, force = false, ...dirs } = {}) {
  return skillTargetsFor(withSkillDefaults(dirs)).map((t) => {
    if (!t.enabled) return { target: t.target, dir: t.dir, enabled: false, home: t.home, skipReason: t.skipReason, rows: [] };
    const rows = installGlobalSkills({ engineRoot, skillsDir: t.dir, dryRun, force });
    return { target: t.target, dir: t.dir, enabled: true, home: t.home, rows };
  });
}

/** Remove aik-owned skill folders across all four tools; foreign folders stay. */
export function removeAllGlobalSkills({ dryRun = false, ...dirs } = {}) {
  return skillTargetsFor(withSkillDefaults(dirs)).map((t) => {
    if (!t.dir) return { target: t.target, dir: t.dir, removed: [] };
    if (dryRun) {
      const st = globalSkillStatus({ skillsDir: t.dir });
      return { target: t.target, dir: t.dir, removed: st.installed };
    }
    return { target: t.target, dir: t.dir, removed: removeGlobalSkills({ skillsDir: t.dir }) };
  });
}

/** Read-only skill status for all four tools. */
export function allGlobalSkillStatus({ engineRoot = ENGINE_ROOT, ...dirs } = {}) {
  const out = {};
  for (const t of skillTargetsFor(withSkillDefaults(dirs))) {
    if (!t.enabled) {
      out[t.target] = { state: 'skipped', dir: t.dir, home: t.home, skipReason: t.skipReason, installed: [], missing: [], foreign: [] };
      continue;
    }
    const st = globalSkillStatus({ engineRoot, skillsDir: t.dir });
    const state = st.missing.length === 0 && st.foreign.length === 0 ? 'installed' : 'partial';
    out[t.target] = { state, dir: t.dir, home: t.home, ...st };
  }
  return out;
}

/** Summarize multi-client skill install rows: preserves Cursor's detailed line and adds a compact per-tool summary for the other tools. */
export function summarizeAllSkillRows(results, { check = false, force = false } = {}) {
  const cursor = results.find((r) => r.target === 'cursor');
  let cursorSummary = cursor ? summarizeRows(cursor.rows) : { line: 'nothing to do', notes: [] };
  if (check && force) cursorSummary = { ...cursorSummary, line: cursorSummary.line.replace(/\bforced:/g, 'would be forced:') };
  const notes = [];
  for (const r of results) {
    if (!r.enabled) continue;
    const prefix = r.dir ? `${shown(r.dir)}/` : '';
    for (const row of r.rows) {
      if (row.action === 'foreign') notes.push(`${prefix}${row.name} exists and is not the aik skill, so it was left alone (/${row.name} will not be available)`);
    }
  }
  const otherParts = [];
  for (const r of results) {
    if (r.target === 'cursor') continue;
    const label = LABEL[r.target];
    if (!r.enabled) {
      otherParts.push(`${label} ${r.skipReason ? `skipped (${r.skipReason})` : `skipped (no ${r.home} folder)`}`);
      continue;
    }
    const counts = (a) => r.rows.filter((x) => x.action === a).length;
    const active = ['installed', 'updated', 'forced'].reduce((s, a) => s + counts(a), 0);
    const unchanged = counts('unchanged');
    const foreign = counts('foreign');
    if (counts('forced')) otherParts.push(`${label} ${check ? 'would be forced' : 'forced'} (${counts('forced')})`);
    else if (counts('installed') && !counts('updated') && !unchanged) otherParts.push(`${label} ${check ? 'would be installed' : 'installed'} (${counts('installed')})`);
    else if (active) otherParts.push(`${label} ${check ? 'would be refreshed' : 'refreshed'} (${active} changed, ${unchanged} current)`);
    else if (unchanged) otherParts.push(`${label} already current (${unchanged})`);
    else if (foreign) otherParts.push(`${label} left alone (${foreign} foreign)`);
    else otherParts.push(`${label} nothing to do`);
  }
  return {
    cursorLine: cursorSummary.line,
    otherLine: otherParts.join('; '),
    notes,
  };
}

/** The checks `aik doctor` adds for global skills across all four tools. */
export function skillDoctorChecks(opts = {}) {
  const status = allGlobalSkillStatus(opts);
  const checks = [];
  for (const target of SKILL_TARGETS) {
    const label = LABEL[target];
    const st = status[target];
    if (st.state === 'skipped') {
      const where = st.skipReason ? `skipped (${st.skipReason})` : `skipped (no ${st.home} folder)`;
      checks.push({ level: 'info', msg: `the global commands are ${where} for ${label}: start ${label} once, then run \`aik update\`` });
    } else if (st.missing.length) {
      checks.push({ level: 'warn', msg: `the global ${label} commands are not installed for: ${st.missing.map((n) => `/${n}`).join(' ')}. Run \`aik update\` (or the installer) to install them` });
    } else if (st.foreign.length) {
      checks.push({ level: 'warn', msg: `some global ${label} command folders are not aik's and were left alone: ${st.foreign.map((n) => `/${n}`).join(' ')}` });
    } else {
      checks.push({ level: 'ok', msg: `the global ${label} commands are installed (/aik and ${st.installed.length - 1} /aik-<verb> routers)` });
    }
  }
  return checks;
}

function main(argv) {
  if (argv[0] !== 'apply') { console.error('usage: node globalskills.mjs apply'); return 2; }
  const results = installAllGlobalSkills();
  const cursor = results.find((r) => r.target === 'cursor');
  for (const r of cursor?.rows ?? []) console.log(`skill=${r.name} action=${r.action}`);
  for (const r of results) {
    if (r.target === 'cursor') continue;
    if (!r.enabled) {
      console.log(`target=${r.target} action=skipped count=0 dir=${r.dir ?? ''}`);
      continue;
    }
    const okCount = r.rows.filter((x) => ['installed', 'updated', 'unchanged', 'forced'].includes(x.action)).length;
    const foreign = r.rows.filter((x) => x.action === 'foreign').map((x) => x.name);
    const action = r.rows.some((x) => x.action === 'installed') ? 'installed' : r.rows.some((x) => x.action === 'updated' || x.action === 'forced') ? 'updated' : 'unchanged';
    console.log(`target=${r.target} action=${action} count=${okCount} dir=${r.dir ?? ''}`);
    for (const f of foreign) console.log(`target_foreign=${r.target} skill=${f} dir=${r.dir ?? ''}`);
  }
  return 0;
}

if (isMain(import.meta.url)) {
  try { process.exit(main(process.argv.slice(2))); } catch (e) { console.error(`aik: ${e.message}`); process.exit(1); }
}
