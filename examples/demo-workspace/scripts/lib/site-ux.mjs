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

/** One plain sentence describing the site; the field names the subject when the workspace sets knowledge.field. */
function landingIntro({ field, profile }) {
  if (field) return `This site is a generated copy of the team knowledge base for ${field}.`;
  if (profile === 'general') return 'This site is a generated copy of the team knowledge base: how things are organised, how work flows, and what was decided.';
  return 'This site is a generated copy of the team knowledge base: architecture, flows, and decisions.';
}

export function buildLandingMarkdown({ team, pages, byRel, stats, field = null, profile = 'software', plan = null }) {
  const lines = [];
  lines.push(`# ${team} knowledge base`, '');
  // with a site plan (publish/site-plan.json) the intro and the start-here list are the plan's; otherwise the fixed wording and pages
  lines.push(plan ? plan.intro : landingIntro({ field, profile }));
  lines.push('');
  if (plan) lines.push(`**Written for:** ${plan.audience}`, '');
  if (!plan) {
    const onboarding = onboardingLandingLines(byRel);
    if (onboarding.length) {
      lines.push(...onboarding);
      return finishLanding(lines, { pages, byRel, stats });
    }
  }
  lines.push('## Start here', '');
  const startRels = plan
    ? plan.start_here.filter((rel) => byRel.has(rel))
    : [byRel.has('kb/start-here.md') ? 'kb/start-here.md' : 'kb/orientation.md', ...(byRel.has('kb/start-here.md') ? ['kb/orientation.md'] : [])].filter((rel) => byRel.has(rel));
  for (const rel of startRels) lines.push(`- [${resolvePageTitle(byRel.get(rel))}](${publishMarkdownHref(LANDING_REL, rel)})`);
  lines.push(`- [All pages](${publishMarkdownHref(LANDING_REL, ALL_PAGES_REL)}) — full catalogue with review status`);
  lines.push('');
  return finishLanding(lines, { pages, byRel, stats });
}

const SERVICE_RE = /^kb\/services\/([^/]+)\/(overview|index)\.md$/;
const summaryOf = (p) => (typeof p?.data?.summary === 'string' && !/^not filled in yet/i.test(p.data.summary) ? p.data.summary.trim() : '');
const minutesOf = (p) => { const n = Number(p?.data?.read_minutes); return Number.isFinite(n) && n > 0 ? ` (${n} min)` : ''; };

/**
 * The overview of a site whose knowledge base has kb/services/: what happens in plain words first (the summary of kb/e2e.md, never
 * invented), then the services grouped by domain, then a staged path. Reading times come from front matter `read_minutes` only.
 * Wire details (topics, keys, endpoints) belong on the contract page, so none are listed here. Empty without service pages.
 */
export function onboardingLandingLines(byRel) {
  const services = [...byRel.values()].filter((p) => SERVICE_RE.test(p.rel)).sort((a, b) => a.rel.localeCompare(b.rel));
  if (!services.length) return [];
  const link = (rel, label) => `[${label ?? resolvePageTitle(byRel.get(rel))}](${publishMarkdownHref(LANDING_REL, rel)})`;
  const lines = [];
  const e2e = byRel.get('kb/e2e.md');
  lines.push('## What happens, in one picture', '');
  lines.push(summaryOf(e2e) || 'Not written yet: give `kb/e2e.md` a `summary` that says, in plain words, what the system does from start to end.');
  if (e2e) lines.push('', `See the main end-to-end flow: ${link('kb/e2e.md')}.`);
  lines.push('', '## Services', '');
  const byDomain = new Map();
  for (const p of services) {
    const d = String(p.data?.domain ?? '').trim() || 'Other';
    if (!byDomain.has(d)) byDomain.set(d, []);
    byDomain.get(d).push(p);
  }
  const domains = [...byDomain.keys()].sort((a, b) => (a === 'Other') - (b === 'Other') || a.localeCompare(b));
  for (const d of domains) {
    if (domains.length > 1) lines.push(`**${d}**`, '');
    for (const p of byDomain.get(d)) {
      const s = summaryOf(p);
      lines.push(`- ${link(p.rel, String(p.data?.service_name ?? resolvePageTitle(p)))}${s ? `: ${s}` : ''}`);
    }
    lines.push('');
  }
  lines.push('## Start here', '');
  const first = services[0];
  const id = SERVICE_RE.exec(first.rel)[1];
  const stages = [
    ['Get oriented', ['kb/start-here.md', 'kb/orientation.md']],
    ['Follow a case from start to end', ['kb/e2e.md']],
    ['Learn the contract between services', ['kb/event-contract.md']],
    ['See where the data lives', ['kb/databases.md']],
    ['Read one service in depth', [first.rel, `kb/services/${id}/apis.md`, `kb/services/${id}/databases.md`]],
  ];
  let n = 0;
  for (const [label, rels] of stages) {
    const here = rels.filter((r) => byRel.has(r));
    if (!here.length) continue;
    n += 1;
    lines.push(`${n}. **${label}**: ${here.map((r) => `${link(r)}${minutesOf(byRel.get(r))}`).join(', ')}`);
  }
  lines.push(`${n + 1}. **See it move**: open **Flow Explorer** in the top menu`, '');
  lines.push(`Every page: ${link(ALL_PAGES_REL, 'All pages')}.`, '');
  return lines;
}

function finishLanding(lines, { pages, byRel, stats }) {
  lines.push('## Ask in Cursor', '');
  lines.push('Run `/aik ask <your question>` in Cursor for an answer written for your field and role, with citations to the sources; run `/aik learn` to get oriented.');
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
    'Every page published on this site. Each article shows its review state in one short line under the title.',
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

export function augmentPagesForSite(ws, pages, left, { team, field = null, profile = 'software', plan = null }) {
  for (const p of pages) {
    p.title = resolvePageTitle(p);
  }
  const byRel = new Map(pages.map((p) => [p.rel, p]));
  const stats = publishStats(ws, pages, left);
  const list = pages.slice();
  const index = list.find((p) => p.rel === 'kb/index.md');
  if (index) {
    index.body = buildLandingMarkdown({ team, pages: list, byRel, stats, field, profile, plan });
    index.title = team ? `${team} knowledge base` : index.title;
    index.data = { ...(index.data ?? {}), summary: 'Where to start, how to ask, status, and sources.' };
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

export function buildSiteNavbar(pages, { allPagesRel = ALL_PAGES_REL, plan = null } = {}) {
  const byRel = new Map(pages.map((p) => [p.rel, p]));
  const item = (label, rel) => (byRel.has(rel) ? { label, to: siteRouteForPageRel(rel) } : null);
  const items = [];
  if (plan) {
    // the plan's first start-here page; no fixed page is assumed
    const a = item('Start here', plan.start_here.find((rel) => byRel.has(rel)));
    if (a) items.push(a);
  } else {
    const startRel = byRel.has('kb/start-here.md') ? 'kb/start-here.md' : 'kb/orientation.md';
    const a = item('Start here', startRel);
    if (a) items.push(a);
    const b = item('Orientation', 'kb/orientation.md');
    if (b && startRel !== 'kb/orientation.md') items.push(b);
  }
  if (byRel.has(allPagesRel)) items.push({ label: 'All pages', to: siteRouteForPageRel(allPagesRel) });
  const oq = item('Open questions', 'kb/open-questions.md');
  if (oq) items.push(oq);
  return items;
}