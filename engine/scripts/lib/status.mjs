// Review status of a page: what a script, a second agent and a human have each signed off.
//
// Two records live in page frontmatter and are written only by scripts:
//   verification:  { verified_by, date, claims_checked, content_hash }   by scripts/verify-stamp.mjs
//   human_review:  { reviewed_by, date, content_hash }                   by scripts/review.mjs (a person at a terminal)
// Both carry a hash of the page content at the time. Editing the page afterwards changes the hash,
// so the record is shown as out of date instead of silently vouching for text nobody checked.
import { sha256 } from './fs-safe.mjs';
import { splitFrontmatter } from './frontmatter.mjs';
import { stringify } from './yaml-lite.mjs';
import { replaceTopLevelBlock } from './workspace.mjs';
import { BANNER_START, BANNER_END } from './claims.mjs';

const BANNER_RE = new RegExp(`${escapeRe(BANNER_START)}[\\s\\S]*?${escapeRe(BANNER_END)}\\n?`);
function escapeRe(s) { return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }

export function stripBanner(body) {
  return body.replace(BANNER_RE, '');
}

const canonical = (v) => {
  if (Array.isArray(v)) return v.map(canonical);
  if (v && typeof v === 'object') return Object.fromEntries(Object.keys(v).sort().map((k) => [k, canonical(v[k])]));
  return v;
};

/**
 * Hash of what a reader relies on: title, summary, evidence label, sources, verified_at and the body
 * (without the generated banner). Excludes roles, kind and the verification / review records themselves.
 */
export function contentHash(data, body) {
  const text = stripBanner(body).replace(/\r\n?/g, '\n').replace(/[ \t]+$/gm, '').replace(/\n{3,}/g, '\n\n').trim();
  return sha256(JSON.stringify({
    title: data.title ?? null,
    summary: data.summary ?? null,
    evidence: data.evidence ?? null,
    sources: canonical(data.sources ?? null),
    verified_at: canonical(data.verified_at ?? null),
    body: text,
  }));
}

/** { agent: 'none'|'current'|'outdated', human: 'none'|'current'|'outdated' } for a parsed page. */
export function reviewState(data, body) {
  const h = contentHash(data, body);
  const st = (rec) => (!rec ? 'none' : rec.content_hash === h ? 'current' : 'outdated');
  return { agent: st(data.verification), human: st(data.human_review), hash: h };
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** "2026-11-19" (or a full ISO timestamp) as "19 Nov 2026"; anything that is not a real calendar date is returned as written. */
export function humanDate(iso) {
  const text = String(iso ?? '');
  const m = /^(\d{4})-(\d{2})-(\d{2})(?:T[\d:.]+(?:Z|[+-]\d{2}:?\d{2})?)?$/.exec(text);
  if (!m) return text;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const when = new Date(Date.UTC(y, mo - 1, d));
  if (mo < 1 || mo > 12 || when.getUTCFullYear() !== y || when.getUTCMonth() !== mo - 1 || when.getUTCDate() !== d) return text;
  return `${d} ${MONTHS[mo - 1]} ${y}`;
}

/** First seven characters of a commit hash, or '' when the page records none. */
export const shortSha = (commit) => (typeof commit === 'string' && /^[0-9a-f]{7,64}$/i.test(commit) ? commit.slice(0, 7) : '');

/**
 * The one short line a reader sees under the title, e.g. "Draft · agent-checked 19 Nov 2026 · source 01117ba".
 * First the state of the human review, then the second-agent check, then the source commit the page was written against.
 */
export function reviewSummary(data, body, { inference = 'forbid' } = {}) {
  const s = reviewState(data, body);
  const v = data.verification;
  const r = data.human_review;
  const parts = [
    s.human === 'current' ? `Reviewed by ${r.reviewed_by} ${humanDate(r.date)}`
    : s.human === 'outdated' ? 'Changed since review'
    : 'Draft',
    s.agent === 'current' ? `agent-checked ${humanDate(v.date)}`
    : s.agent === 'outdated' ? 'agent check out of date'
    : 'not agent-checked',
  ];
  const sha = shortSha(data.verified_at?.commit);
  if (sha) parts.push(`source ${sha}`);
  if (inference === 'label' && data.evidence === 'inferred') parts.push('contains labelled inferences');
  return parts.join(' \u00b7 ');
}

/** The full account behind the short line, as Markdown list items (the site shows it collapsed). */
export function reviewDetails(data, body, { inference = 'forbid' } = {}) {
  const s = reviewState(data, body);
  const v = data.verification;
  const r = data.human_review;
  const human =
    s.human === 'current' ? `**Reviewed by ${r.reviewed_by} on ${humanDate(r.date)}.**`
    : s.human === 'outdated' ? `Reviewed by ${r.reviewed_by} on ${humanDate(r.date)}, **but the page has changed since: treat it as not reviewed.**`
    : '**Not reviewed by a human.** An agent drafted this page; treat it as a draft until a teammate confirms it.';
  const agent =
    s.agent === 'current' ? `**Passed on ${humanDate(v.date)}** (${v.claims_checked} claims checked against their sources).`
    : s.agent === 'outdated' ? `Passed on ${humanDate(v.date)}, **but the page has changed since: treat it as not checked.**`
    : '**Not done.**';
  const lines = [`- Human review: ${human}`, `- Second-agent check: ${agent}`];
  if (data.evidence) lines.push(`- Evidence: **${EVIDENCE_LABEL[data.evidence] ?? String(data.evidence)}**${inference === 'label' && data.evidence === 'inferred' ? ', with labelled inferences' : ''}`);
  const at = data.verified_at;
  if (at?.date) lines.push(`- Checked against the sources on ${humanDate(at.date)}${at.commit ? `, at commit ${at.commit}` : ''}`);
  return lines;
}

const EVIDENCE_LABEL = { verified: 'Verified', 'documented-only': 'Documented only', inferred: 'Inferred' };

export function bannerText(data, body, { inference = 'forbid' } = {}) {
  return [
    `${BANNER_START} - generated by scripts/sync-status.mjs from the page's review records; do not edit by hand -->`,
    `> ${reviewSummary(data, body, { inference })}`,
    BANNER_END,
  ];
}

/** Put the banner right after the first "# " heading (or at the top of the body); idempotent. */
export function withBanner(body, banner) {
  const lines = body.split('\n');
  const s = lines.findIndex((l) => l.includes(BANNER_START));
  if (s !== -1) {
    const e = lines.findIndex((l, i) => i >= s && l.includes(BANNER_END));
    lines.splice(s, (e === -1 ? s : e) - s + 1);
    if (s > 0 && lines[s - 1].trim() === '') lines.splice(s - 1, 1);
  }
  let fence = false;
  let h1 = -1;
  for (let i = 0; i < lines.length; i++) {
    if (/^\s*(```|~~~)/.test(lines[i])) fence = !fence;
    if (!fence && /^#\s+\S/.test(lines[i])) { h1 = i; break; }
  }
  const at = h1 + 1;
  const insert = ['', ...banner];
  if (lines[at] !== undefined && lines[at].trim() !== '') insert.push('');
  lines.splice(at, 0, ...insert);
  return lines.join('\n');
}

/** Replace or add one top-level block in a page's frontmatter without touching the rest of the file. */
export function setFrontmatterBlock(pageText, key, value) {
  const src = pageText.replace(/\r\n?/g, '\n');
  if (!src.startsWith('---\n')) throw new Error('page has no frontmatter');
  const end = src.indexOf('\n---', 3);
  if (end === -1) throw new Error('frontmatter is not closed');
  const yamlText = src.slice(4, end);
  const next = replaceTopLevelBlock(yamlText, key, stringify({ [key]: value }));
  return `---\n${next.replace(/\n+$/, '')}${src.slice(end)}`;
}

export function readPage(text) {
  const { data, body, bodyStartLine } = splitFrontmatter(text);
  return { data, body, bodyStartLine };
}
