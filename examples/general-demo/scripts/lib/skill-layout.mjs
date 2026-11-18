// Where a workspace keeps the instructions of the aik skills, and how to tell the old layout from the new one.
//
// Since 0.10.0 the instruction text of each skill lives at `.aik/skills/<verb>/` (SKILL.md plus companion files). Cursor
// does not scan that folder, so the machine-wide `/aik-<verb>` commands (installed once per machine, see src/globalskills.mjs)
// are the only skills with those names. Before 0.10.0 the same text lived at `.cursor/skills/aik-<verb>/`, which Cursor does
// scan: such a folder hides the global command of the same name, so `aik upgrade` moves it and `aik doctor` points it out.
import fs from 'node:fs';
import path from 'node:path';

export const SKILLS_DIR = '.aik/skills';
export const LEGACY_SKILLS_DIR = '.cursor/skills';

/** Workspace-relative path of a verb's skill file in the current layout. */
export const skillFile = (verb) => `${SKILLS_DIR}/${verb}/SKILL.md`;

/** Workspace-relative path of a verb's skill file in the layout before 0.10.0. */
export const legacySkillFile = (verb) => `${LEGACY_SKILLS_DIR}/aik-${verb}/SKILL.md`;

/** The verbs that have a machine-wide `/aik-<verb>` command (one per folder of engine/skills; a test keeps this list in step). */
export const AIK_VERBS = ['add', 'ask', 'brief', 'check', 'check-change', 'explore', 'handover', 'ingest', 'learn', 'learn-code', 'onboard', 'own', 'prepare', 'publish', 'reconcile', 'refresh', 'shape', 'share', 'verify'];

const isFile = (p) => { try { return fs.statSync(p).isFile(); } catch { return false; } };

/** Names (`aik-ask`, ...) of the `.cursor/skills/aik-<verb>` folders that hold a SKILL.md: skills Cursor would show, and that hide the global command of the same name. */
export function legacyNestedSkills(ws) {
  let names = [];
  try { names = fs.readdirSync(path.join(ws, LEGACY_SKILLS_DIR)); } catch { return []; }
  return names.filter((n) => AIK_VERBS.includes(n.replace(/^aik-/, '')) && n.startsWith('aik-') && isFile(path.join(ws, LEGACY_SKILLS_DIR, n, 'SKILL.md'))).sort();
}

/**
 * Which skill file to follow for `verb` in this workspace.
 * layout 'current': .aik/skills/<verb>/SKILL.md exists. 'legacy': only the pre-0.10.0 nested copy exists (follow it, and say an
 * upgrade is due). 'missing': neither (an engine too old to have the skill, or not a workspace).
 */
export function locateSkill(ws, verb) {
  if (!/^[a-z][a-z0-9-]{0,30}$/.test(verb)) throw new Error(`"${verb}" is not a skill name`);
  const current = path.join(ws, skillFile(verb));
  if (isFile(current)) return { layout: 'current', file: current };
  const legacy = path.join(ws, legacySkillFile(verb));
  if (isFile(legacy)) return { layout: 'legacy', file: legacy };
  return { layout: 'missing', file: null };
}
