// The product lifecycle as configuration: stages, artifact kinds, tiers and word budgets.
//
// The defaults below are what a workspace gets if it never opens the `lifecycle` block of
// atlas.config.yaml. A team changes the lifecycle by adding or overriding entries there
// (see docs/lifecycle.md); no script needs editing, because every check reads this resolved view.
//
// Overrides merge per kind and per field: a team's `kinds.story.sections` replaces the default
// sections list for `story` and leaves every other field alone. A kind the engine does not know
// is a new kind: it needs a stage and a section list, and a template under templates/work/.
import path from 'node:path';
import { safeJoin, NAME_RE } from './fs-safe.mjs';

export const WORK_ID_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;

/** A work item id names a folder under work/, so it must not be able to name anything else. */
export function assertWorkId(id) {
  if (typeof id !== 'string' || !WORK_ID_RE.test(id) || id.includes('..')) {
    throw new Error(`Invalid work item id "${id}". Use 1-64 letters, digits, dots, hyphens or underscores, starting with a letter or digit (for example PEB-42).`);
  }
  return id;
}

export const DEFAULT_STAGES = ['discover', 'define', 'design', 'build', 'verify', 'release', 'learn'];

export const DEFAULT_TIERS = {
  levels: ['small', 'medium', 'high'],
  high_triggers: [
    'a contract, schema or event that other teams or systems consume changes',
    'data is migrated or rewritten',
    'money moves',
    'ordering or idempotency matters (the same thing must not happen twice, or in the wrong order)',
    'authentication or authorization changes',
    'a core user journey changes',
  ],
  high_requires: ['design-note'],
};

export const DEFAULT_BUDGETS = { human_words: 300, brief_words: 600 };

const COMMON = { enabled: true, parents: [], budget: 'human', sections: [], criteria: false, tiered: false, generated: false, per_role: false, grounding: 'none', cited_sections: [], proposal_sections: [], uncited_sections: ['Open questions'], covers_criteria: null };

export const DEFAULT_KINDS = {
  opportunity: { ...COMMON, stage: 'discover', owner_role: 'ba-product', sections: ['Problem', 'Who is affected', 'Open questions'] },
  epic: { ...COMMON, stage: 'define', owner_role: 'ba-product', parents: ['opportunity'], sections: ['Objective', 'In scope', 'Out of scope', 'Open questions'] },
  feature: { ...COMMON, stage: 'define', owner_role: 'ba-product', parents: ['epic', 'opportunity'], tiered: true, criteria: true, sections: ['Objective', 'In scope', 'Out of scope', 'Acceptance criteria', 'Open questions'] },
  story: { ...COMMON, stage: 'define', owner_role: 'ba-product', parents: ['feature', 'epic', 'opportunity'], tiered: true, criteria: true, sections: ['Objective', 'In scope', 'Out of scope', 'Acceptance criteria', 'Open questions'] },
  'design-note': { ...COMMON, stage: 'design', owner_role: 'tech-lead', parents: ['feature', 'story'], budget: 'brief', sections: ['Context', 'Decision', 'Consequences', 'Open questions'] },
  brief: { ...COMMON, stage: 'build', owner_role: 'developer', parents: ['story', 'feature'], generated: true, per_role: true, budget: 'brief', grounding: 'sections', sections: ['Goal', 'What exists today', 'Proposed', 'Scope', 'Open questions'], cited_sections: ['What exists today'], proposal_sections: ['Proposed'] },
  check: { ...COMMON, stage: 'verify', owner_role: 'qa', parents: ['story', 'feature'], generated: true, budget: 'brief', grounding: 'all', covers_criteria: 'Criteria', sections: ['Criteria', 'Scope', 'Open questions'] },
  'release-note': { ...COMMON, stage: 'release', owner_role: 'ba-product', parents: ['story', 'feature', 'epic'], generated: true, grounding: 'all', sections: ['What changed', 'Not included', 'Open questions'] },
  outcome: { ...COMMON, stage: 'learn', owner_role: 'ba-product', parents: ['story', 'feature', 'epic', 'opportunity'], grounding: 'all', sections: ['Expected', 'Result', 'Open questions'], uncited_sections: ['Open questions', 'Expected'], evidence_section: 'Result' },
};

const FIELDS = Object.keys(COMMON).concat(['stage', 'owner_role', 'template', 'evidence_section']);

/**
 * The lifecycle in force for a config: defaults plus the team's overrides, validated.
 * Returns { stages, tiers, budgets, kinds, problems }. problems are messages about the team's block
 * (lint-work reports them as errors); the returned view is still usable.
 */
export function resolveLifecycle(config) {
  const team = config?.lifecycle ?? {};
  const problems = [];
  const stages = Array.isArray(team.stages) && team.stages.length ? team.stages.map(String) : [...DEFAULT_STAGES];
  const tiers = { ...DEFAULT_TIERS, ...(team.tiers ?? {}) };
  const budgets = { ...DEFAULT_BUDGETS, ...(team.budgets ?? {}) };
  const roles = new Set(config?.roles ?? []);

  const kinds = {};
  for (const [name, def] of Object.entries(DEFAULT_KINDS)) kinds[name] = { ...def, template: `templates/work/${name}.md` };
  for (const [name, over] of Object.entries(team.kinds ?? {})) {
    if (!NAME_RE.test(name)) { problems.push(`lifecycle.kinds.${name}: a kind name is 1-63 lowercase letters, digits or hyphens`); continue; }
    if (!over || typeof over !== 'object' || Array.isArray(over)) { problems.push(`lifecycle.kinds.${name}: expected a mapping of settings`); continue; }
    for (const k of Object.keys(over)) if (!FIELDS.includes(k)) problems.push(`lifecycle.kinds.${name}.${k}: unknown setting (known: ${FIELDS.join(', ')})`);
    const known = DEFAULT_KINDS[name];
    if (!known) {
      if (typeof over.stage !== 'string') problems.push(`lifecycle.kinds.${name}: a new kind needs a stage`);
      if (!Array.isArray(over.sections) || over.sections.length === 0) problems.push(`lifecycle.kinds.${name}: a new kind needs a list of required sections`);
    }
    kinds[name] = { ...(known ?? COMMON), template: `templates/work/${name}.md`, ...over };
  }

  for (const [name, k] of Object.entries(kinds)) {
    const at = `lifecycle.kinds.${name}`;
    if (!stages.includes(k.stage)) problems.push(`${at}.stage: "${k.stage}" is not one of the lifecycle stages (${stages.join(', ')})`);
    for (const p of k.parents ?? []) if (!kinds[p]) problems.push(`${at}.parents: "${p}" is not a known kind`);
    if (!(k.budget === 'human' || k.budget === 'brief' || (Number.isInteger(Number(k.budget)) && Number(k.budget) > 0))) problems.push(`${at}.budget: use human, brief or a number of words`);
    if (!['all', 'sections', 'none'].includes(k.grounding)) problems.push(`${at}.grounding: use all, sections or none`);
    if (k.grounding === 'sections' && !(k.cited_sections ?? []).length) problems.push(`${at}.cited_sections: grounding "sections" needs the list of sections that must cite`);
    for (const s of [...(k.cited_sections ?? []), ...(k.proposal_sections ?? [])]) if (!(k.sections ?? []).includes(s)) problems.push(`${at}: "${s}" is named as a cited or proposal section but is not in sections`);
    // owner_role is guidance, so a team that renamed roles is not told off about the engine's defaults, only about its own choices
    if (team.kinds?.[name]?.owner_role && roles.size && !roles.has(k.owner_role)) problems.push(`${at}.owner_role: "${k.owner_role}" is not a role in atlas.config.yaml (known: ${[...roles].join(', ')})`);
    if (typeof k.template === 'string' && (/(^|\/)\.\.(\/|$)/.test(k.template) || path.isAbsolute(k.template) || !k.template.startsWith('templates/'))) problems.push(`${at}.template: must be a path under templates/`);
  }
  return { stages, tiers, budgets, kinds, problems };
}

export function budgetWords(lc, kind) {
  const b = lc.kinds[kind].budget;
  if (b === 'human') return Number(lc.budgets.human_words);
  if (b === 'brief') return Number(lc.budgets.brief_words);
  return Number(b);
}

/** File name of an artifact of a kind inside work/<ID>/. */
export function artifactFileName(lc, kind, role) {
  const k = lc.kinds[kind];
  if (!k) throw new Error(`Unknown artifact kind "${kind}" (known: ${Object.keys(lc.kinds).join(', ')})`);
  if (k.per_role) {
    if (!role || !NAME_RE.test(role)) throw new Error(`A ${kind} is written per role: say which with --role <role>`);
    return `${kind}-${role}.md`;
  }
  if (role) throw new Error(`${kind} is not written per role; drop --role`);
  return `${kind}.md`;
}

/** Inverse of artifactFileName: { kind, role } for a file name in work/<ID>/, or null if it is not an artifact. */
export function parseArtifactFileName(lc, name) {
  if (!name.endsWith('.md')) return null;
  const stem = name.slice(0, -3);
  if (lc.kinds[stem] && !lc.kinds[stem].per_role) return { kind: stem, role: null };
  for (const [kind, k] of Object.entries(lc.kinds)) {
    if (k.per_role && stem.startsWith(`${kind}-`) && NAME_RE.test(stem.slice(kind.length + 1))) return { kind, role: stem.slice(kind.length + 1) };
  }
  return null;
}

/** Absolute path of an artifact, validated so it cannot leave work/<ID>/. */
export function artifactPath(ws, lc, id, kind, role) {
  assertWorkId(id);
  return safeJoin(ws, 'work', id, artifactFileName(lc, kind, role));
}
