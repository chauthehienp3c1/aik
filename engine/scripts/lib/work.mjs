// Reading work/ artifacts and their review records.
//
// An artifact is work/<ID>/<kind>.md (or <kind>-<role>.md). Records in its frontmatter, written only by scripts:
//   approval:            { approved_by, date, content_hash }          scripts/work.mjs approve (a person at a terminal)
//   verification:        { verified_by, date, claims_checked, ... }   scripts/verify-stamp.mjs (second agent, claims vs sources)
//   completeness_check:  { verified_by, date, blocks_judged, ... }    scripts/verify-stamp.mjs --completeness (second agent, original vs slim)
// Each carries a hash of what the owner relies on, so editing the artifact afterwards shows the record as out of date.
import fs from 'node:fs';
import path from 'node:path';
import { sha256, walk } from './fs-safe.mjs';
import { splitFrontmatter } from './frontmatter.mjs';
import { stripBanner } from './status.mjs';
import { BANNER_START, BANNER_END, segmentBody, wordCount, needsCitation, plainText } from './claims.mjs';
import { parseArtifactFileName } from './lifecycle.mjs';

/** One generated list per slim artifact: work/<ID>/left-out-<artifact name>.md (a work item can have several slim artifacts). */
export const LEFT_OUT_RE = /^left-out-[a-z0-9][a-z0-9.-]*\.md$/;
export const leftOutFile = (artifactFile) => `left-out-${artifactFile.replace(/\.md$/, '')}.md`;

const canonical = (v) => {
  if (Array.isArray(v)) return v.map(canonical);
  if (v && typeof v === 'object') return Object.fromEntries(Object.keys(v).sort().map((k) => [k, canonical(v[k])]));
  return v;
};

export const normalizeBody = (body) => stripBanner(body).replace(/\r\n?/g, '\n').replace(/[ \t]+$/gm, '').replace(/\n{3,}/g, '\n\n').trim();

/** Hash of what a reader relies on in a work artifact: its identity fields and its body (without the generated banner). */
export function workHash(data, body) {
  return sha256(JSON.stringify({
    title: data.title ?? null, kind: data.kind ?? null, owner: data.owner ?? null, origin: data.origin ?? null,
    parent: data.parent ?? null, derived_from: data.derived_from ?? null, tier: data.tier ?? null, role: data.role ?? null,
    paths: canonical(data.paths ?? null), body: normalizeBody(body),
  }));
}

/** Every file under work/<ID>/. Artifacts carry kind/role; anything else is flagged unknown (left-out-*.md is generated, not an artifact). */
export function listWork(ws, lc) {
  const root = path.join(ws, 'work');
  const out = [];
  for (const rel of walk(root)) {
    const parts = rel.split('/');
    const wsRel = `work/${rel}`;
    if (parts.length === 1) { if (parts[0] !== '.gitkeep' && parts[0] !== 'README.md') out.push({ rel: wsRel, id: null, stray: true }); continue; }
    if (parts.length > 2 || !parts[1].endsWith('.md')) continue; // attachments and sub-folders are the team's own
    const id = parts[0];
    const file = parts[1];
    if (LEFT_OUT_RE.test(file)) { out.push({ rel: wsRel, id, generated: true, file }); continue; }
    const text = fs.readFileSync(path.join(root, rel), 'utf8');
    const a = { rel: wsRel, id, file, text, data: null, body: text, bodyStartLine: 1, error: null, ...(parseArtifactFileName(lc, file) ?? { kind: null, role: null }), named: parseArtifactFileName(lc, file) !== null };
    try { Object.assign(a, splitFrontmatter(text)); } catch (e) { a.error = e.message; a.errorLine = e.line ?? 1; }
    out.push(a);
  }
  return out;
}

export const isArtifact = (a) => a.named && !a.stray && !a.generated;

/** { approval, agent, completeness: 'none'|'current'|'outdated' } */
export function workState(data, body) {
  const h = workHash(data, body);
  const st = (rec) => (!rec ? 'none' : rec.content_hash === h ? 'current' : 'outdated');
  return { approval: st(data.approval), agent: st(data.verification), completeness: st(data.completeness_check), hash: h };
}

/**
 * `own` is what scripts/lib/own.mjs knows about the artifact's ownership note, or null: { state: 'none'|'unsigned'|'signed'|'outdated',
 * owner, date, unsure, expected }. With no note and nothing expected it adds nothing, so a banner is unchanged until ownership is used.
 */
export function workBanner(data, body, kindDef = {}, own = null) {
  const s = workState(data, body);
  const a = data.approval;
  const approval =
    s.approval === 'current' ? `**Approved by ${a.approved_by} on ${a.date}.**`
    : s.approval === 'outdated' ? `Approved by ${a.approved_by} on ${a.date}, **but it has changed since: treat it as not approved.**`
    : `**Not approved by its owner (${data.owner}).** Treat it as a proposal.`;
  const v = data.verification;
  const agent =
    s.agent === 'current' ? `Claims check: **passed on ${v.date}** (${v.claims_checked} checked against their sources).`
    : s.agent === 'outdated' ? `Claims check passed on ${v.date}, **but it has changed since.**`
    : 'Claims check: **not done.**';
  const c = data.completeness_check;
  const completeness = !data.derived_from ? ''
    : s.completeness === 'current' ? ` Completeness check: **passed on ${c.date}** (${c.blocks_judged} left-out blocks judged).`
    : s.completeness === 'outdated' ? ` Completeness check passed on ${c.date}, **but it has changed since.**`
    : ' Completeness check: **not done.**';
  const proposals = (kindDef.proposal_sections ?? []).length ? ` Under ${kindDef.proposal_sections.map((x) => `"${x}"`).join(', ')} is an agent's proposal, not fact.` : '';
  const ownership = !own ? ''
    : own.state === 'signed' ? ` Ownership note: **answered by ${own.owner} on ${own.date}** (${own.unsure} not sure).`
    : own.state === 'unsigned' ? ` Ownership note recorded on ${own.date}, **not signed by ${own.owner}.**`
    : own.state === 'outdated' ? ` Ownership note from ${own.date}, **but lines it quotes have changed.**`
    : own.expected ? ' Ownership note: **not done.**' : '';
  return [
    `${BANNER_START} - generated by scripts/sync-status.mjs from the artifact's records; do not edit by hand -->`,
    `> **Status.** ${approval} ${agent}${completeness}${proposals}${ownership}`,
    BANNER_END,
  ];
}

const ciEq = (a, b) => String(a).trim().toLowerCase() === String(b).trim().toLowerCase();
const inList = (list, name) => (list ?? []).some((x) => ciEq(x, name));

/** Does this statement of an artifact need a citation? A slim artifact (derived_from) needs one on every line; otherwise the kind decides. */
export function mustCite(kindDef, derived, unit) {
  const mode = derived ? 'all' : kindDef.grounding;
  if (mode === 'none') return false;
  const plain = plainText(unit.text);
  // an absence cannot be cited: a slim artifact says so with a fixed marker instead of inventing something to quote
  if (/^not stated in the original\.?$/i.test(plain)) return false;
  // a verdict of "no evidence" says there is nothing to cite
  if (kindDef.covers_criteria && inList([kindDef.covers_criteria], unit.section) && /^(?:\d+[.)]\s*)?[*_]{0,2}no evidence\b/i.test(plain.replace(/\s+/g, ' '))) return false;
  if (inList(kindDef.uncited_sections, unit.section) || inList(kindDef.proposal_sections, unit.section)) return false;
  if (mode === 'sections' && !inList(kindDef.cited_sections, unit.section)) return false;
  return needsCitation(unit, { summary: null });
}

/** Words a reader has to read: statements and list items, not headings, banner, comments or footnote definitions. */
export function bodyWords(body, bodyStartLine = 1) {
  return segmentBody(body, bodyStartLine).units.reduce((n, u) => n + (u.kind === 'code' ? 0 : wordCount(u.text)), 0);
}

/** Sentences of a text, normalized for comparison; sentences shorter than minWords are ignored. */
export function sentences(text, minWords = 8) {
  const plain = text.replace(/\[\^[A-Za-z0-9_-]+\]/g, '').replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/[`*_>|#]/g, ' ');
  const out = [];
  for (const piece of plain.split(/(?<=[.!?])\s+|\n+/)) {
    const norm = piece.toLowerCase().replace(/^\s*(?:[-+]|\d+[.)])\s+/, '').replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim();
    if (norm.split(' ').length >= minWords) out.push(norm);
  }
  return out;
}

export { BANNER_START, BANNER_END };
