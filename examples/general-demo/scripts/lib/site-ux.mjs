// Landing page, full catalogue, navbar, and publish-time stats for `aik publish site`.
import fs from 'node:fs';
import path from 'node:path';
import { walk, safeJoin } from './fs-safe.mjs';
import { loadManifest } from './workspace.mjs';
import { reviewState } from './status.mjs';
import { isPlaceholder, isGenerated } from './kb.mjs';
import { computeCoverage } from './kb-coverage.mjs';
import { resolvePageTitle } from './publish.mjs';
const docPathOf = (rel) => (rel.startsWith('kb/') ? rel.slice(3) : rel);

/** Workspace-relative markdown href (same form kb/ pages use so publish link rewriting resolves it). */
export function publishMarkdownHref(fromRel, toRel) {
  return path.posix.relative(path.posix.dirname(fromRel), toRel);
}

/** Docusaurus route for a published page (respects landing `slug: /`). */
export function siteRouteForPageRel(rel) {
  if (rel === 'kb/index.md') return '/';
  const short = docPathOf(rel).replace(/\.md$/, '');
  return `/${short}`;
}

const EVIDENCE_LABEL = { verified: 'Verified', 'documented-only': 'Documented only', inferred: 'Inferred' };
export const ALL_PAGES_REL = 'kb/aik-all-pages.md';

/** Pages listed in the All pages catalogue (excludes landing and the catalogue itself). */
export function cataloguePageCount(pages) {
  return pages.filter((p) => p.rel !== 'kb/index.md' && p.rel !== ALL_PAGES_REL).length;
}

export function sectionOf(rel) {
  const short = rel.startsWith('kb/') ? rel.slice(3) : rel;
  const parts = short.split('/');
  if (parts.length <= 1) return '—';
  return parts[0];
}

function humanYes(data, body) {
  if (!data || body == null) return 'no';
  return reviewState(data, body).human === 'current' ? 'yes' : 'no';
}

export function pageEvidenceLabel(page) {
  const data = page?.data;
  if (isPlaceholder(page)) return 'not filled in';
  if (isGenerated(page)) return 'generated';
  return EVIDENCE_LABEL[data?.evidence] ?? (data?.evidence ? String(data.evidence) : '—');
}

function checkedDate(data) {
  return data?.verified_at?.date ?? '—';
}

function countOpenQuestions(ws) {
  const file = path.join(ws, 'kb', 'open-questions.md');
  if (!fs.existsSync(file)) return 0;
  const body = fs.readFileSync(file, 'utf8');
  const bullets = (body.match(/^[-*] /gm) ?? []).length;
  const tableRows = (body.match(/^\|\s*\d+\s*\|/gm) ?? []).length;
  return Math.max(bullets, tableRows);
}

function countFindings(ws) {
  const dir = path.join(ws, 'findings');
  if (!fs.existsSync(dir)) return 0;
  return walk(dir).filter((f) => f.endsWith('.md') && f !== 'index.md' && /^F-\d+\.md$/i.test(path.basename(f))).length;
}

function inventoryTotals(ws) {
  const invDir = path.join(ws, 'sources', 'inventory');
  const rows = [];
  if (!fs.existsSync(invDir)) return rows;
  for (const name of fs.readdirSync(invDir)) {
    if (!name.endsWith('.json')) continue;
    const id = name.replace(/\.json$/, '');
    try {
      const raw = JSON.parse(fs.readFileSync(path.join(invDir, name), 'utf8'));
      if (raw && Array.isArray(raw.items)) {
        rows.push({
          id,
          total: raw.items.length,
          truncated: Array.isArray(raw.truncated) && raw.truncated.length > 0,
        });
      }
    } catch { /* skip malformed */ }
  }
  return rows.sort((a, b) => a.id.localeCompare(b.id));
}

export function publishStats(ws, pages, left) {
  const kb = pages.filter((p) => p.rel.startsWith('kb/') && p.rel !== 'kb/index.md');
  const filled = kb.filter((p) => !isPlaceholder(p) && !isGenerated(p));
  const counts = {
    total: pages.length,
    verified: filled.filter((p) => p.data?.evidence === 'verified').length,
    documented: filled.filter((p) => p.data?.evidence === 'documented-only').length,
    inferred: filled.filter((p) => p.data?.evidence === 'inferred').length,
    humanReviewed: filled.filter((p) => p.data && reviewState(p.data, p.body).human === 'current').length,
    placeholders: left.filter((l) => l.why.startsWith('placeholder')).length + kb.filter(isPlaceholder).length,
  };
  const dates = filled.map((p) => p.data?.verified_at?.date).filter(Boolean).sort();
  const manifest = fs.existsSync(path.join(ws, 'sources', 'manifest.yaml')) ? loadManifest(ws, { check: false }) : { sources: [] };
  const inventory = inventoryTotals(ws);
  let coverage = null;
  try {
    const report = computeCoverage(ws);
    const t = report.total;
    if (t.doc_lines_total || t.inventory_items_total) coverage = t;
  } catch { /* malformed workspace — omit coverage line */ }
  return {
    counts,
    checkedRange: dates.length ? { min: dates[0], max: dates[dates.length - 1] } : null,
    openQuestions: countOpenQuestions(ws),
    findings: countFindings(ws),
    sources: manifest.sources ?? [],
    inventory,
    coverage,
  };
}

const LANDING_REL = 'kb/index.md';
const ALL_PAGES_FROM = ALL_PAGES_REL;

export function buildLandingMarkdown({ team, pages, byRel, stats, roleOrder }) {
  const lines = [];
  lines.push(`# ${team} knowledge base`, '');
  lines.push(`This site is a generated copy of the team knowledge base: architecture, flows, decisions, and reading paths by role.`);
  lines.push('');
  lines.push('## Start here', '');
  const startRel = byRel.has('kb/start-here.md') ? 'kb/start-here.md' : 'kb/orientation.md';
  if (byRel.has(startRel)) lines.push(`- [${resolvePageTitle(byRel.get(startRel))}](${publishMarkdownHref(LANDING_REL, startRel)})`);
  if (byRel.has('kb/orientation.md') && startRel !== 'kb/orientation.md') {
    lines.push(`- [${resolvePageTitle(byRel.get('kb/orientation.md'))}](${publishMarkdownHref(LANDING_REL, 'kb/orientation.md')})`);
  }
  lines.push(`- [All pages](${publishMarkdownHref(LANDING_REL, ALL_PAGES_REL)}) — full catalogue with review status`);
  lines.push('');
  lines.push('## Reading paths by role', '');
  const roles = pages.filter((p) => p.rel.startsWith('roles/'));
  const sorted = roles.slice().sort((a, b) => {
    const ia = roleOrder.indexOf(path.posix.basename(a.rel, '.md'));
    const ib = roleOrder.indexOf(path.posix.basename(b.rel, '.md'));
    return (ia < 0 ? 1e6 : ia) - (ib < 0 ? 1e6 : ib) || a.rel.localeCompare(b.rel);
  });
  if (sorted.length) for (const p of sorted) lines.push(`- [${resolvePageTitle(p)}](${publishMarkdownHref(LANDING_REL, p.rel)})`);
  else lines.push('- No role reading paths are published yet.');
  lines.push('');
  lines.push('## Status', '');
  const c = stats.counts;
  lines.push(`- **Pages in catalogue:** ${cataloguePageCount(pages)} (same set as the All pages table)`);
  lines.push(`- **Evidence:** ${c.verified} verified · ${c.documented} documented only · ${c.inferred} inferred`);
  const filledN = c.verified + c.documented + c.inferred;
  lines.push(`- **Human review:** ${c.humanReviewed} of ${filledN} filled kb page(s) confirmed by a teammate`);
  if (stats.checkedRange) lines.push(`- **Last checked:** ${stats.checkedRange.min} – ${stats.checkedRange.max}`);
  const oq = byRel.has('kb/open-questions.md');
  if (oq) lines.push(`- **Open questions:** ${stats.openQuestions} ([list](${publishMarkdownHref(LANDING_REL, 'kb/open-questions.md')}))`);
  else lines.push(`- **Open questions:** ${stats.openQuestions} (not published on this site)`);
  if (byRel.has('kb/doc-vs-code.md')) lines.push(`- **Doc vs code findings:** ${stats.findings} ([summary](${publishMarkdownHref(LANDING_REL, 'kb/doc-vs-code.md')}))`);
  else lines.push(`- **Doc vs code findings:** ${stats.findings} (doc-vs-code page not published on this site)`);
  if (c.placeholders) lines.push(`- **Not filled in yet:** ${c.placeholders} page(s) left out of this publish`);
  if (stats.coverage) {
    lines.push(`- **Citation coverage:** ${stats.coverage.doc_pct}% of ingested document lines · ${stats.coverage.inventory_pct}% of repo inventory items`);
  }
  const truncatedRepos = (stats.inventory ?? []).filter((r) => r.truncated);
  if (truncatedRepos.length) {
    lines.push(`- **Inventory caps:** ${truncatedRepos.length} repo(s) hit extraction limits (truncated) — run \`aik coverage\` for detail`);
  }
  lines.push('');
  lines.push('## Sources', '');
  lines.push('| Source | Type | Commit / version | Last sync |');
  lines.push('| --- | --- | --- | --- |');
  for (const s of stats.sources) {
    const sha = s.commit ? String(s.commit).slice(0, 7) : (s.version ?? '—');
    lines.push(`| ${s.id} | ${s.type} | ${sha} | ${s.fetched ?? '—'} |`);
  }
  if (stats.inventory.length) {
    lines.push('');
    lines.push('### Inventory totals', '');
    for (const row of stats.inventory) {
      const cap = row.truncated ? ' _(truncated)_' : '';
      lines.push(`- **${row.id}:** ${row.total} item(s)${cap}`);
    }
  }
  lines.push('');
  return lines.join('\n');
}

export function buildAllPagesMarkdown(pages) {
  const rows = pages
    .filter((p) => p.rel !== 'kb/index.md' && p.rel !== ALL_PAGES_REL)
    .slice()
    .sort((a, b) => resolvePageTitle(a).localeCompare(resolvePageTitle(b)) || a.rel.localeCompare(b.rel));
  const lines = [
    '# All pages',
    '',
    'Every page published on this site. Per-page review banners on each article are unchanged.',
    '',
    '| Page | Section | Evidence | Checked | Human reviewed |',
    '| --- | --- | --- | --- | --- |',
  ];
  for (const p of rows) {
    const title = resolvePageTitle(p).replace(/\|/g, '\\|');
    lines.push(`| [${title}](${publishMarkdownHref(ALL_PAGES_FROM, p.rel)}) | ${sectionOf(p.rel)} | ${pageEvidenceLabel(p)} | ${checkedDate(p.data)} | ${humanYes(p.data, p.body)} |`);
  }
  lines.push('');
  return lines.join('\n');
}

export function augmentPagesForSite(ws, pages, left, { team, roleOrder = [] }) {
  for (const p of pages) {
    p.title = resolvePageTitle(p);
  }
  const byRel = new Map(pages.map((p) => [p.rel, p]));
  const stats = publishStats(ws, pages, left);
  const list = pages.slice();
  const index = list.find((p) => p.rel === 'kb/index.md');
  if (index) {
    index.body = buildLandingMarkdown({ team, pages: list, byRel, stats, roleOrder });
    index.title = team ? `${team} knowledge base` : index.title;
    index.data = { ...(index.data ?? {}), summary: 'Where to start, reading paths, status, and sources.' };
  }
  if (!byRel.has(ALL_PAGES_REL)) {
    list.push({
      rel: ALL_PAGES_REL,
      title: 'All pages',
      data: { summary: 'Catalogue of every published page.', evidence: 'documented-only' },
      body: buildAllPagesMarkdown(list),
      text: '',
    });
  }
  return { pages: list, stats, allPagesRel: ALL_PAGES_REL };
}

export function buildSiteNavbar(pages, { allPagesRel = ALL_PAGES_REL } = {}) {
  const byRel = new Map(pages.map((p) => [p.rel, p]));
  const item = (label, rel) => (byRel.has(rel) ? { label, to: siteRouteForPageRel(rel) } : null);
  const startRel = byRel.has('kb/start-here.md') ? 'kb/start-here.md' : 'kb/orientation.md';
  const items = [];
  const a = item('Start here', startRel);
  if (a) items.push(a);
  const b = item('Orientation', 'kb/orientation.md');
  if (b && startRel !== 'kb/orientation.md') items.push(b);
  const roles = pages.filter((p) => p.rel.startsWith('roles/'));
  if (roles.length && byRel.has('kb/index.md')) {
    items.push({
      label: 'Reading paths',
      to: `${siteRouteForPageRel('kb/index.md')}#reading-paths-by-role`,
      activeBaseRegex: '^$',
    });
  }
  if (byRel.has(allPagesRel)) items.push({ label: 'All pages', to: siteRouteForPageRel(allPagesRel) });
  const oq = item('Open questions', 'kb/open-questions.md');
  if (oq) items.push(oq);
  return items;
}