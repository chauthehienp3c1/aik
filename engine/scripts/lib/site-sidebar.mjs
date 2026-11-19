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
  const sections = newcomerSections(profile);
  const hasAllPages = pages.some((p) => p.rel === ALL_PAGES_REL);
  const bySection = new Map(sections.map((s) => [s.key, []]));
  for (const p of pages) {
    if (p.rel === 'kb/index.md') continue;
    const sec = newcomerSectionOf(p.rel);
    if (sec && bySection.has(sec)) bySection.get(sec).push(p);
  }
  const out = ['index', ...(hasAllPages ? ['aik-all-pages'] : [])];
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
    else {
      lines.push(`${pad}[${item.label}]${item.link?.type === 'doc' ? ` → ${item.link.id}` : ''}`);
      if (item.items?.length) lines.push(...sidebarTreeLines(item.items, indent + 1));
    }
  }
  return lines;
}