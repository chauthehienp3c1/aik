// The optional site plan: publish/site-plan.json holds the menu (sidebar groups) and the landing intro of the published site, written at
// publish time from the material (skills/aik-publish). aik never writes it. When it is absent the automatic grouping is used; when it is
// present and wrong, publishing fails with the list of problems - a plan is never silently ignored.
import fs from 'node:fs';
import path from 'node:path';
import { validate } from './schema.mjs';
import { loadSchema } from './workspace.mjs';
import { ALL_PAGES_REL } from './site-ux.mjs';

export const SITE_PLAN_REL = 'publish/site-plan.json';
export const START_HERE_LABEL = 'Start here';
const MAX_PLAN_BYTES = 256 * 1024;
/** Labels the generated sidebar already uses. */
const RESERVED_LABELS = new Set([START_HERE_LABEL.toLowerCase(), 'all pages']);
/** Plain text: no HTML, code spans, links or addresses, and a single line. */
const NOT_PLAIN = /[<>`]|\]\(|https?:\/\/|\bwww\./i;
const CONTROL = /[\u0000-\u001f\u007f]/;

/** Why a piece of text is not plain, or '' when it is. */
function notPlainReason(text) {
  if (CONTROL.test(text)) return 'must be one line of plain text (no line breaks or control characters)';
  if (NOT_PLAIN.test(text)) return 'must be plain text: no links, addresses, HTML or code';
  if (text !== text.trim()) return 'must not start or end with a space';
  return '';
}

/** Every page the plan places, in menu order: start_here first, then each group. Tolerates a plan that is not valid. */
export function placedRels(plan) {
  const rels = [];
  if (Array.isArray(plan?.start_here)) rels.push(...plan.start_here);
  if (Array.isArray(plan?.groups)) for (const g of plan.groups) if (Array.isArray(g?.pages)) rels.push(...g.pages);
  return rels.filter((r) => typeof r === 'string');
}

/**
 * Everything wrong with a plan, as sentences naming the field: the schema first, then what a schema cannot say (every path exists and
 * is published, no page listed twice, plain text, distinct labels). `pages` and `left` are the result of gatherPages.
 */
export function sitePlanProblems(plan, { ws, pages, left = [], schema = loadSchema('site-plan') }) {
  const problems = validate(plan, schema);
  if (plan === null || typeof plan !== 'object' || Array.isArray(plan)) return problems;
  const published = new Set(pages.map((p) => p.rel));
  const why = new Map(left.map((l) => [l.rel, l.why]));
  const firstAt = new Map();

  for (const key of ['audience', 'intro']) {
    if (typeof plan[key] !== 'string') continue;
    const reason = notPlainReason(plan[key]);
    if (reason) problems.push(`${key}: ${reason}`);
  }

  const checkPage = (rel, at) => {
    if (typeof rel !== 'string' || !rel) return;
    if (rel.startsWith('/') || rel.includes('\\') || rel !== path.posix.normalize(rel) || rel.split('/').includes('..')) {
      problems.push(`${at}: "${rel}" is not a workspace-relative path such as kb/system/map.md`);
      return;
    }
    if (rel === 'kb/index.md') problems.push(`${at}: kb/index.md is the landing page; the site always starts with it`);
    else if (rel === ALL_PAGES_REL) problems.push(`${at}: ${rel} is generated; the menu always links the All pages catalogue`);
    else if (!published.has(rel)) {
      if (!fs.existsSync(path.join(ws, rel))) problems.push(`${at}: ${rel} does not exist`);
      else problems.push(`${at}: ${rel} is not published (${why.get(rel) ?? 'outside include: in aik.config.yaml'}); a page that is left out cannot be in the menu`);
    }
    if (firstAt.has(rel)) problems.push(`${at}: ${rel} is already listed at ${firstAt.get(rel)}; a page appears once in the menu`);
    else firstAt.set(rel, at);
  };

  if (Array.isArray(plan.start_here)) plan.start_here.forEach((rel, i) => checkPage(rel, `start_here[${i}]`));
  if (Array.isArray(plan.groups)) {
    const labels = new Map();
    plan.groups.forEach((g, gi) => {
      if (g === null || typeof g !== 'object') return;
      if (typeof g.label === 'string') {
        const at = `groups[${gi}].label`;
        const reason = notPlainReason(g.label);
        if (reason) problems.push(`${at}: ${reason}`);
        const key = g.label.trim().toLowerCase();
        if (RESERVED_LABELS.has(key)) problems.push(`${at}: "${g.label}" is a name the site menu already uses`);
        else if (labels.has(key)) problems.push(`${at}: "${g.label}" repeats the label of groups[${labels.get(key)}]`);
        else labels.set(key, gi);
      }
      if (Array.isArray(g.pages)) g.pages.forEach((rel, pi) => checkPage(rel, `groups[${gi}].pages[${pi}]`));
    });
  }
  return problems;
}

/** The refusal printed when a plan is present and wrong. */
export function sitePlanError(problems) {
  const lines = problems.map((p) => `  - ${p}`).join('\n');
  return new Error(`Not publishing: ${SITE_PLAN_REL} is not valid (${problems.length} problem${problems.length === 1 ? '' : 's'}). Fix it, or delete it to use the automatic menu:\n${lines}`);
}

/** The plan of this workspace, or null when there is none. Throws, with every problem listed, when there is one and it is not valid. */
export function loadSitePlan(ws, { pages, left = [] }) {
  const file = path.join(ws, SITE_PLAN_REL);
  let stat;
  try { stat = fs.lstatSync(file); } catch { return null; }
  if (!stat.isFile()) throw sitePlanError([`${SITE_PLAN_REL} is not a regular file`]);
  if (stat.size > MAX_PLAN_BYTES) throw sitePlanError([`${SITE_PLAN_REL} is larger than ${MAX_PLAN_BYTES / 1024} KB`]);
  let plan;
  try { plan = JSON.parse(fs.readFileSync(file, 'utf8')); } catch (e) { throw sitePlanError([`not valid JSON: ${e.message}`]); }
  const problems = sitePlanProblems(plan, { ws, pages, left });
  if (problems.length) throw sitePlanError(problems);
  return plan;
}
