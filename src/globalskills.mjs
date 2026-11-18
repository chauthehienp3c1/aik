// The machine-wide Cursor skills: the `/aik` front door and one thin router per verb (`/aik-ask`, `/aik-onboard`, ...).
//
// Each router is generated from ONE template (global/router.template.md) plus the `description` and
// `disable-model-invocation` lines of the real skill in engine/skills/aik-<verb>/SKILL.md, so what Cursor shows in
// autocomplete stays accurate and nothing is hand-maintained thirteen times. A router only finds the workspace
// (`aik resolve`) and sends the agent to the workspace's own copy of the instructions, `.aik/skills/<verb>/SKILL.md`.
//
// Ownership: a folder under ~/.cursor/skills is ours only if it holds just SKILL.md and that file carries the marker.
// Install and refresh write only such folders; a folder that is not ours is left alone, and a router folder of ours whose
// verb this engine no longer has is removed. Used by `aik update` and by install.sh (`node src/globalskills.mjs apply`).
import fs from 'node:fs';
import path from 'node:path';
import { isMain } from '../engine/scripts/lib/fs-safe.mjs';
import { ENGINE_ROOT } from './managed.mjs';
import { SKILL_MARKER, globalSkillsDir, globalSkillState, installGlobalSkill } from './home.mjs';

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

function main(argv) {
  if (argv[0] !== 'apply') { console.error('usage: node globalskills.mjs apply'); return 2; }
  const rows = installGlobalSkills();
  for (const r of rows) console.log(`skill=${r.name} action=${r.action}`);
  return 0;
}

if (isMain(import.meta.url)) {
  try { process.exit(main(process.argv.slice(2))); } catch (e) { console.error(`aik: ${e.message}`); process.exit(1); }
}
