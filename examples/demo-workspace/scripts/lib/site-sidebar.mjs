// Newcomer-ordered Docusaurus sidebar: hide index-only pages, flatten single-child folders.
import path from 'node:path';
import { ALL_PAGES_REL } from './site-ux.mjs';
import { newcomerSectionOf, newcomerSections, sectionSummaryFromPages } from './kb-sections.mjs';
import { placedRels, START_HERE_LABEL } from './site-plan.mjs';

const docPathOf = (rel) => (rel.startsWith('kb/') ? rel.slice(3) : rel);
const docIdOf = (rel) => docPathOf(rel).replace(/\.md$/, '');
const titleCase = (s) => s.replace(/[-_]+/g, ' ').replace(/^./, (c) => c.toUpperCase());

const SYSTEM_MAP_ORDER = ['system/map.md', 'system/service-map.md', 'system/system-map.md'];

function systemRank(rel) {
  const short = docPathOf(rel);
  const i = SYSTEM_MAP_ORDER.indexOf(short);
  if (i >= 0) return i;
  if (short.startsWith('system/')) {
    const name = path.posix.basename(short, '.md');
    if (!['map', 'service-map', 'system-map', 'overview'].includes(name)) return 100;
    return 200;
  }
  return 300;
}

function sortSystem(a, b) {
  const d = systemRank(a.rel) - systemRank(b.rel);
  return d || docPathOf(a.rel).localeCompare(docPathOf(b.rel));
}

function sortDefault(a, b) {
  return docPathOf(a.rel).localeCompare(docPathOf(b.rel));
}

function isOverviewPage(rel) {
  return /\/overview\.md$/.test(rel) || path.posix.basename(docPathOf(rel), '.md') === 'overview';
}

/**
 * When a folder has an overview plus detail pages, keep overview as category link only (not duplicated in items).
 */
function folderLayout(pages) {
  const byFolder = new Map();
  for (const p of pages) {
    const short = docPathOf(p.rel);
    const parts = short.split('/');
    const folder = parts.length > 1 ? parts[0] : '';
    if (!byFolder.has(folder)) byFolder.set(folder, []);
    byFolder.get(folder).push(p);
  }
  return byFolder;
}

function buildFolderNode(folder, pages) {
  const overview = pages.find((p) => isOverviewPage(p.rel));
  const detail = pages.filter((p) => p !== overview);
  const items = detail.map((p) => docIdOf(p.rel));
  if (items.length === 0 && overview) return docIdOf(overview.rel);
  if (items.length === 1 && !overview) return items[0];
  if (items.length === 1 && overview) {
    return {
      type: 'category',
      label: titleCase(folder),
      collapsed: false,
      link: { type: 'doc', id: docIdOf(overview.rel) },
      items,
    };
  }
  const node = {
    type: 'category',
    label: titleCase(folder),
    collapsed: false,
    items: detail.length ? items : pages.map((p) => docIdOf(p.rel)),
  };
  if (overview && detail.length) node.link = { type: 'doc', id: docIdOf(overview.rel) };
  return node;
}

function flattenedFolderItems(pages) {
  const overview = pages.find((p) => isOverviewPage(p.rel));
  const detail = pages.filter((p) => p !== overview);
  if (!detail.length) return pages.map((p) => docIdOf(p.rel));
  return detail.map((p) => docIdOf(p.rel));
}

function sectionItems(sectionPages) {
  const kbOnly = sectionPages.filter((p) => p.rel.startsWith('kb/') && p.rel !== 'kb/index.md');
  const byFolder = folderLayout(kbOnly);
  const rootFiles = (byFolder.get('') ?? []).sort(sortDefault);
  const folders = [...byFolder.keys()].filter((f) => f).sort();
  const WORK_FOLDER_ORDER = ['current', 'delivery', 'decisions'];
  const folderRank = (f) => { const i = WORK_FOLDER_ORDER.indexOf(f); return i < 0 ? 50 : i; };
  if (folders.length > 1 && !rootFiles.length) {
    const out = [];
    for (const folder of [...folders].sort((a, b) => folderRank(a) - folderRank(b) || a.localeCompare(b))) {
      const pages = byFolder.get(folder).slice().sort(sortDefault);
      out.push(...flattenedFolderItems(pages));
    }
    return out;
  }
  if (folders.length === 1 && !rootFiles.length) {
    const folder = folders[0];
    const pages = byFolder.get(folder).slice();
    if (folder === 'system') pages.sort(sortSystem);
    else pages.sort(sortDefault);
    return flattenedFolderItems(pages);
  }
  const out = [];
  for (const p of rootFiles) out.push(docIdOf(p.rel));
  for (const folder of folders) {
    const pages = byFolder.get(folder).slice();
    if (folder === 'system') pages.sort(sortSystem);
    else pages.sort(sortDefault);
    if (pages.length === 1) {
      out.push(docIdOf(pages[0].rel));
      continue;
    }
    out.push(buildFolderNode(folder, pages));
  }
  return out;
}

/**
 * Sidebar for publish site UX: newcomer path, no empty categories, optional folders (work, findings, roles) last.
 */
export function buildNewcomerSidebar(pages, { profile = 'software' } = {}) {
  const onboarding = buildServicesSidebar(pages);
  const placed = new Set(onboarding.placed);
  if (placed.size) pages = pages.filter((p) => !placed.has(p.rel));
  const sections = newcomerSections(profile);
  const hasAllPages = pages.some((p) => p.rel === ALL_PAGES_REL);
  const bySection = new Map(sections.map((s) => [s.key, []]));
  for (const p of pages) {
    if (p.rel === 'kb/index.md') continue;
    const sec = newcomerSectionOf(p.rel);
    if (sec && bySection.has(sec)) bySection.get(sec).push(p);
  }
  const out = ['index', ...onboarding.items, ...(hasAllPages ? ['aik-all-pages'] : [])];
  for (const { key, label } of sections) {
    const secPages = bySection.get(key) ?? [];
    if (!secPages.length) continue;
    const items = sectionItems(secPages);
    if (!items.length) continue;
    const description = sectionSummaryFromPages(secPages);
    out.push({
      type: 'category',
      label,
      collapsed: false,
      link: { type: 'generated-index', description },
      items,
    });
  }
  for (const top of ['work', 'findings', 'roles']) {
    const ps = pages.filter((p) => p.rel.startsWith(`${top}/`));
    if (ps.length) {
      out.push({
        type: 'category',
        label: titleCase(top),
        collapsed: true,
        items: ps.map((p) => docIdOf(p.rel)),
      });
    }
  }
  return out;
}

// ---- onboarding structure: Across services, then Services by domain ---------------------------------------------------------------

/** Fixed sub-pages of a service, in menu order: kb/services/<id>/<file>. The overview is the category's own link. */
export const SERVICE_SUBPAGES = [
  ['e2e.md', 'End-to-end cases'],
  ['databases.md', 'Databases'],
  ['apis.md', 'APIs'],
];
const SERVICE_OVERVIEW = ['overview.md', 'index.md'];
/** Cross-service pages at the kb root, in menu order; end-to-end cases also come from kb/e2e/. */
const ACROSS = [['e2e.md', 'End-to-end cases'], ['event-contract.md', 'Event contract'], ['databases.md', 'Databases']];
export const FLOW_EXPLORER_ROUTE = '/flow-explorer';

const listOf = (v) => (Array.isArray(v) ? v.map(String) : typeof v === 'string' && v.trim() ? v.split(',').map((x) => x.trim()) : []);
const docItem = (p, label) => {
  const services = listOf(p.data?.services);
  if (!label && !services.length) return docIdOf(p.rel);
  return { type: 'doc', id: docIdOf(p.rel), ...(label ? { label } : {}), ...(services.length ? { customProps: { services } } : {}) };
};

/**
 * The onboarding menu, used when the knowledge base has kb/services/<id>/ pages: an "Across services" category (kb/e2e.md and
 * kb/e2e/ cases, kb/event-contract.md, kb/databases.md) and a "Services" category with one sub-category per domain (front matter
 * `domain` of the service overview; one domain shows no domain level), each service a collapsed category whose link is its overview
 * and whose items are End-to-end cases, Databases, APIs, its other pages, then a Flow Explorer link scoped to it.
 * Returns { items, placed }: the sidebar items and the page rels they hold. No service pages: nothing.
 */
export function buildServicesSidebar(pages) {
  const byRel = new Map(pages.map((p) => [p.rel, p]));
  const services = new Map();
  for (const p of pages) {
    const m = /^kb\/services\/([^/]+)\/(.+\.md)$/.exec(p.rel);
    if (!m) continue;
    if (!services.has(m[1])) services.set(m[1], []);
    services.get(m[1]).push([m[2], p]);
  }
  if (!services.size) return { items: [], placed: [] };
  const placed = [];
  const items = [];

  const across = [];
  for (const [file, label] of ACROSS) {
    const p = byRel.get(`kb/${file}`);
    const cases = file === 'e2e.md' ? pages.filter((x) => x.rel.startsWith('kb/e2e/')).sort(sortDefault) : [];
    if (!p && !cases.length) continue;
    if (p) placed.push(p.rel);
    placed.push(...cases.map((x) => x.rel));
    if (!cases.length) { across.push(docItem(p, label)); continue; }
    across.push({
      type: 'category', label, collapsed: true,
      ...(p ? { link: { type: 'doc', id: docIdOf(p.rel) } } : {}),
      items: cases.map((x) => docItem(x)),
    });
  }
  if (across.length) items.push({ type: 'category', label: 'Across services', collapsed: false, items: across });

  const domains = new Map();
  for (const [id, files] of [...services].sort((a, b) => a[0].localeCompare(b[0]))) {
    const named = new Map(files);
    const overview = SERVICE_OVERVIEW.map((f) => named.get(f)).find(Boolean);
    const label = (overview?.data?.service_name ?? overview?.data?.title ?? titleCase(id)).toString();
    const domain = (overview?.data?.domain ?? '').toString().trim();
    const subs = [];
    for (const [file, subLabel] of SERVICE_SUBPAGES) if (named.has(file)) subs.push(docItem(named.get(file), subLabel));
    const fixed = new Set([...SERVICE_OVERVIEW, ...SERVICE_SUBPAGES.map(([f]) => f)]);
    const rest = files.filter(([f]) => !fixed.has(f) || (SERVICE_OVERVIEW.includes(f) && named.get(f) !== overview)).map(([, p]) => p).sort(sortDefault);
    subs.push(...rest.map((p) => docItem(p)));
    subs.push({ type: 'link', label: 'Flow Explorer', href: `${FLOW_EXPLORER_ROUTE}?service=${encodeURIComponent(id)}`, className: 'aik-flow-link' });
    placed.push(...files.map(([, p]) => p.rel));
    const node = {
      type: 'category', label, collapsed: true,
      ...(overview ? { link: { type: 'doc', id: docIdOf(overview.rel) } } : {}),
      customProps: { service: id, ...(domain ? { domain } : {}) },
      items: subs,
    };
    if (!domains.has(domain)) domains.set(domain, []);
    domains.get(domain).push(node);
  }
  const keys = [...domains.keys()].sort((a, b) => (a === '') - (b === '') || a.localeCompare(b));
  const serviceItems = keys.length === 1
    ? domains.get(keys[0])
    : keys.map((d) => ({
      type: 'category', label: `${d || 'Other'} (${domains.get(d).length})`, collapsible: true, collapsed: false,
      customProps: { domain: d || 'Other', count: domains.get(d).length }, items: domains.get(d),
    }));
  items.push({ type: 'category', label: 'Services', collapsed: false, items: serviceItems });
  return { items, placed };
}

/**
 * Next and previous inside a service: Docusaurus follows the sidebar order across categories, so without this the last page of
 * one service would lead into the next service. Returns Map(docId -> { pagination_prev?: null, pagination_next?: null }) for the
 * service overview (no previous) and the service's last page (no next; the Flow Explorer link follows it in the menu).
 */
export function servicePagination(sidebar) {
  const out = new Map();
  const ids = (items) => items.flatMap((x) => (typeof x === 'string' ? [x] : x.type === 'doc' ? [x.id] : x.type === 'category' ? [...(x.link?.type === 'doc' ? [x.link.id] : []), ...ids(x.items ?? [])] : []));
  const walk = (items) => {
    for (const x of items) {
      if (!x || typeof x !== 'object' || x.type !== 'category') continue;
      if (x.customProps?.service) {
        const list = ids([x]);
        if (!list.length) continue;
        const set = (id, key) => out.set(id, { ...(out.get(id) ?? {}), [key]: null });
        set(list[0], 'pagination_prev');
        set(list[list.length - 1], 'pagination_next');
      } else walk(x.items ?? []);
    }
  };
  walk(sidebar);
  return out;
}

/** Adds the front-matter keys of `servicePagination` to the converted docs ({ path, text }); other docs are returned as they are. */
export function withServicePagination(docs, sidebar) {
  const keys = servicePagination(sidebar);
  if (!keys.size) return docs;
  return docs.map((d) => {
    const k = keys.get(d.path.replace(/\.md$/, ''));
    if (!k || !d.text.startsWith('---\n')) return d;
    const lines = Object.keys(k).map((key) => `${key}: null`).join('\n');
    return { ...d, text: `---\n${lines}\n${d.text.slice(4)}` };
  });
}

/**
 * Sidebar from a site plan (publish/site-plan.json): the home page, Start here, the plan's groups in its order, then All pages and
 * Open questions when published and not placed by the plan. Pages the plan does not list stay out of the menu and are in All pages.
 */
export function buildPlanSidebar(pages, plan) {
  const byRel = new Map(pages.map((p) => [p.rel, p]));
  const category = (label, rels) => ({
    type: 'category',
    label,
    collapsed: false,
    link: { type: 'generated-index', description: sectionSummaryFromPages(rels.map((r) => byRel.get(r)).filter(Boolean)) },
    items: rels.map(docIdOf),
  });
  const out = ['index'];
  if (plan.start_here.length) out.push(category(START_HERE_LABEL, plan.start_here));
  for (const g of plan.groups) out.push(category(g.label, g.pages));
  if (byRel.has(ALL_PAGES_REL)) out.push('aik-all-pages');
  if (byRel.has('kb/open-questions.md') && !placedRels(plan).includes('kb/open-questions.md')) out.push('open-questions');
  return out;
}

/** Flatten sidebar tree to text lines for tests and publish logs. */
export function sidebarTreeLines(sidebar, indent = 0) {
  const pad = '  '.repeat(indent);
  const lines = [];
  for (const item of sidebar) {
    if (typeof item === 'string') lines.push(`${pad}${item}`);
    else if (item.type === 'doc') lines.push(`${pad}${item.id}${item.label ? ` (${item.label})` : ''}`);
    else if (item.type === 'link') lines.push(`${pad}[${item.label}] → ${item.href}`);
    else {
      lines.push(`${pad}[${item.label}]${item.link?.type === 'doc' ? ` → ${item.link.id}` : ''}`);
      if (item.items?.length) lines.push(...sidebarTreeLines(item.items, indent + 1));
    }
  }
  return lines;
}