// `aik publish site`: the knowledge base as a Docusaurus site. aik writes three things into a template (the pages as plain Markdown under
// docs/, a generated sidebar, one settings file) and the person's own npm builds it. Nothing here runs npm except buildSite(), the explicit
// build step, and nothing here pushes: that is lib/site-deploy.mjs, after a typed confirmation.
// Contract of a template: engine/publishers/docusaurus.md.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { walk, safeJoin, writeFileEnsured, isInside, today } from './fs-safe.mjs';
import { neutraliseMarkdown } from './render.mjs';
import { makeLinker, unpublishedNoteMap, resolvePageTitle } from './publish.mjs';
import { parseRemote } from './own.mjs';
import { isRepoUrl } from './repo-ingest.mjs';
import { readYamlFile, replaceTopLevelBlock, loadConfig } from './workspace.mjs';
import { stringify } from './yaml-lite.mjs';
import { analyseTemplate, adaptTemplateInWorkdir, ensureOfflineSearch, CONFIG_FILES, SIDEBAR_FILES, hasDocsPlugin } from './site-template-adapt.mjs';
import { linkifyFootnotes } from './site-citation-links.mjs';
import { parseCitation } from './citations.mjs';
import { reviewSummary, reviewDetails, stripBanner } from './status.mjs';
import { augmentPagesForSite, buildSiteNavbar, ALL_PAGES_REL as SITE_ALL_PAGES } from './site-ux.mjs';
import { buildNewcomerSidebar, buildPlanSidebar, withServicePagination } from './site-sidebar.mjs';
import { addGlossaryTips, addProcedureAids, summaryBoxLines, parseGlossary, splitLongDocs, GLOSSARY_REL } from './site-reader.mjs';
export { expandSplitPages } from './site-reader.mjs';
import { loadManifest, loadLocal } from './workspace.mjs';

export const BUNDLED_TEMPLATE = '.aik/publishers/docusaurus/default';
export const DEFAULT_SITE_DIR = '.aik/site';
export const SITE_MARKER = '.aik-publish';
/** What aik writes into a template; everything else in it is the template's. */
export const GENERATED = { docs: 'docs', sidebar: 'sidebars.generated.json', settings: 'aik-site.json' };
const KEEP_IN_WORKDIR = new Set(['node_modules', 'build', '.docusaurus', '.aik-install', SITE_MARKER]);
const NOT_COPIED = new Set(['.git', 'node_modules', 'build', '.docusaurus', GENERATED.docs, GENERATED.sidebar, GENERATED.settings]);
const MAX_TEMPLATE_BYTES = 20 * 1024 * 1024;

// ---- the pages ---------------------------------------------------------------------------------------------------------------------

/** Where a published page lives under docs/: kb/ is the root of the site, every other folder (work/, findings/, roles/ when a team lists it) keeps its name. */
export const docPathOf = (rel) => (rel.startsWith('kb/') ? rel.slice(3) : rel);
const docIdOf = (rel) => docPathOf(rel).replace(/\.md$/, '');

const LANDING_REL = 'kb/index.md';
const EVIDENCE_LABEL = { verified: 'Verified', 'documented-only': 'Documented only', inferred: 'Inferred' };
const FENCE = /^ {0,3}(`{3,}|~{3,})/;

function evidenceLine(data) {
  if (!data?.evidence && !data?.verified_at) return '';
  const parts = [];
  if (data.evidence) parts.push(`**${EVIDENCE_LABEL[data.evidence] ?? String(data.evidence)}**`);
  const v = data.verified_at;
  if (v?.date) parts.push(`checked ${v.date}${v.commit ? ` at commit ${v.commit}` : ''}`);
  return parts.join(' · ');
}

/**
 * The header of a knowledge-base page on the site: one short line (state of the review, second-agent check, source commit) and, collapsed
 * under it, the full account. Returns the lines to put right under the title, or [] when the page carries no review records
 * (generated pages such as the landing page and the catalogue).
 */
export function siteHeaderLines(data, body) {
  if (!data || (!data.evidence && !data.verified_at && !data.verification && !data.human_review)) return [];
  const opts = { inference: 'label' };
  return [
    `> ${neutraliseMarkdown(reviewSummary(data, body, opts))}`,
    '',
    '<details class="aik-review-details"><summary>Review details</summary>',
    '',
    ...reviewDetails(data, body, opts).map((l) => neutraliseMarkdown(l)),
    '',
    '</details>',
  ];
}

// ---- footnotes as a Sources section ---------------------------------------------------------------------------------------------------

const FOOTNOTE_DEF = /^\[\^([A-Za-z0-9_-]+)\]:[ \t]+(.*)$/;
const FOOTNOTE_REF = /\[\^([A-Za-z0-9_-]+)\](?!:)/g;
export const sourceAnchor = (n) => `aik-src-${n}`;

/**
 * Text from a citation as safe inline HTML text. neutraliseMarkdown wrote "&lt;" for each "<" that could start a tag; that is undone first so
 * the reader sees the original character, then every character that HTML or Markdown could act on becomes a numeric character reference.
 * Nothing in a quote, path, repo or locator can therefore open a tag, close the surrounding <details>, start emphasis, a code span or a link.
 */
export function htmlText(text) {
  return String(text).replace(/&lt;/g, '<').replace(/[&<>"'`*_\[\]\\~{}@]/g, (c) => `&#${c.charCodeAt(0)};`)
    // Docusaurus turns a web or e-mail address in decoded text into a link, even inside <code>, and fails the build on one it cannot parse
    // (a quote can hold anything): an invisible <wbr> after the scheme, "www." and "@" splits the text so no address is recognised
    .replace(/\b(https?|ftp|mailto):/gi, '$1:<wbr>').replace(/\bwww\./gi, 'www.<wbr>').replace(/&#64;/g, '<wbr>&#64;');
}

/** A URL for an href attribute: http(s) only, the characters HTML could act on as references; anything else is dropped. */
function htmlHref(url) {
  if (!/^https?:\/\/[^\s<>"']+$/i.test(url)) return null;
  return url.replace(/[&<>"'`]/g, (c) => `&#${c.charCodeAt(0)};`);
}

function locatorLabel(cit) {
  if (cit.kind === 'code') return `${cit.path}:${cit.start}${cit.end !== cit.start ? `-${cit.end}` : ''}`;
  if (cit.kind === 'lines') return `L${cit.start}${cit.end !== cit.start ? `-${cit.end}` : ''}`;
  if (cit.kind === 'pr') return `#${cit.pr}`;
  return `@${cit.ts}`;
}

/** One tidy row: where the statement comes from (source, then path:lines as a link when the remote is known), the quoted text collapsed. */
function sourceRow(n, text, { manifest, local, gitlabHosts, clickable }) {
  const anchor = `<a id="${sourceAnchor(n)}"></a>`;
  const parsed = parseCitation(text);
  if (parsed.error) return `${n}. ${anchor}${text}`;
  const { cit } = parsed;
  let url = null;
  if (clickable && manifest?.sources?.length) {
    const linked = linkifyFootnotes(`[^x]: ${text}`, manifest, { enabled: true, local, gitlabHosts });
    url = /\]\((https?:\/\/[^)\s]+)\)/.exec(linked)?.[1] ?? null;
  }
  const loc = htmlText(locatorLabel(cit));
  const href = url ? htmlHref(url) : null;
  const parts = [`<strong>${htmlText(cit.source)}</strong>`, href ? `<a href="${href}">${loc}</a>` : loc];
  if (cit.quote) parts.push(`<details class="aik-source-quote"><summary>Quoted text</summary><code>${htmlText(cit.quote)}</code></details>`);
  return `${n}. ${anchor}${parts.join(' · ')}`;
}

/**
 * The footnotes of a page as a "Sources" section: each inline marker becomes a link to its row, each definition one row (source,
 * path:lines, quote collapsed), numbered in the order the markers appear; a definition no marker refers to is not shown. A page with no footnotes is returned as it is.
 */
export function sourcesSection(body, { manifest = null, local = null, gitlabHosts = [], clickable = true } = {}) {
  const lines = body.split('\n');
  const defs = new Map();
  const defAt = new Set();
  const fenced = new Set();
  let fence = null;
  lines.forEach((line, i) => {
    if (fence) {
      fenced.add(i);
      const close = FENCE.exec(line);
      if (close && close[1][0] === fence[0] && close[1].length >= fence.length && line.trim() === close[1]) fence = null;
      return;
    }
    const open = FENCE.exec(line);
    if (open) { fence = open[1]; fenced.add(i); return; }
    const d = FOOTNOTE_DEF.exec(line);
    if (d && !defs.has(d[1])) { defs.set(d[1], d[2].trim()); defAt.add(i); }
  });
  if (!defs.size) return body;
  const numbers = new Map();
  const numberOf = (id) => { if (!numbers.has(id)) numbers.set(id, numbers.size + 1); return numbers.get(id); };
  const kept = [];
  const keptFenced = new Set();
  lines.forEach((line, i) => {
    if (defAt.has(i)) return;
    if (fenced.has(i)) { keptFenced.add(kept.length); kept.push(line); return; }
    kept.push(line.split(/(`+[^`]*`+)/).map((part, k) => (k % 2 === 1 ? part : part.replace(FOOTNOTE_REF, (all, id) => (defs.has(id) ? `[\\[${numberOf(id)}\\]](#${sourceAnchor(numberOf(id))})` : all)))).join(''));
  });
  // an "Evidence" heading that only held the definitions is replaced by the Sources section
  let end = kept.length;
  while (end > 0 && kept[end - 1].trim() === '') end--;
  const ev = kept.findLastIndex((l, i) => !keptFenced.has(i) && /^#{1,6}\s+Evidence\s*#*\s*$/i.test(l));
  const head = ev !== -1 && kept.slice(ev + 1, end).every((l) => l.trim() === '') ? kept.slice(0, ev) : kept.slice(0, end);
  while (head.length && head[head.length - 1].trim() === '') head.pop();
  const titled = kept.some((l, i) => !keptFenced.has(i) && /^#{2}\s+Sources\s*#*\s*$/i.test(l));
  const rows = [...numbers].sort((a, b) => a[1] - b[1]).map(([id, n]) => sourceRow(n, defs.get(id), { manifest, local, gitlabHosts, clickable }));
  if (!rows.length) return [...head, ''].join('\n'); // definitions nothing refers to are not shown
  return [...head, '', `## ${titled ? 'Source references' : 'Sources'}`, '', ...rows, ''].join('\n');
}

/** When a link target is not published, plain text plus an optional reason from unpublishedNoteMap. */
function demoteLinkText(fromRel, href, text, demoteNotes) {
  const [pathPart] = href.split('#');
  if (pathPart === '' || /^[A-Za-z][A-Za-z0-9+.-]*:/.test(pathPart)) return text;
  let rel;
  try { rel = path.posix.normalize(path.posix.join(path.posix.dirname(fromRel), decodeURI(pathPart))); } catch { return text; }
  const note = demoteNotes.get(rel) ?? (rel.startsWith('kb/') ? demoteNotes.get(rel.slice(3)) : undefined);
  if (note) return `${text} (${note})`;
  return text;
}

/** Rewrite relative Markdown links to where the target page now lives; a link to a page that is not published becomes plain text. */
function rewriteLinks(body, link, { fromRel = '', demoteNotes = new Map() } = {}) {
  let fence = null;
  const LINK = /(!?)\[([^\]]*)\]\(([^)\s]+)((?:\s+"[^"]*")?)\)/g;
  return body.split('\n').map((line) => {
    if (fence) {
      const close = FENCE.exec(line);
      if (close && close[1][0] === fence[0] && close[1].length >= fence.length && line.trim() === close[1]) fence = null;
      return line;
    }
    const open = FENCE.exec(line);
    if (open) { fence = open[1]; return line; }
    // inline code is set aside while links are rewritten (a link's text may itself be code: [`kb/`](../kb/index.md))
    const code = [];
    const masked = line.replace(/`+[^`]*`+/g, (m) => { code.push(m); return `\u0000${code.length - 1}\u0000`; });
    return masked.replace(LINK, (all, bang, text, href, title) => {
      if (bang) return all;
      if (/^https?:\/\//i.test(href) && !validUrl(href)) return text; // an address Docusaurus cannot parse would fail the build
      const r = link(href);
      return r ? `[${text}](${r.href}${title})` : demoteLinkText(fromRel, href, text, demoteNotes);
    }).replace(/\u0000(\d+)\u0000/g, (_, i) => code[Number(i)]);
  }).join('\n');
}

const validUrl = (u) => { try { new URL(u); return true; } catch { return false; } };

const BARE_HTTP = /\bhttps?:\/\/[^\s<\u0000]+/gi;

/** [start, end) indexes of double-quoted spans; backslash escapes the next character (including "). */
export function findDoubleQuotedSpans(line) {
  const spans = [];
  for (let i = 0; i < line.length; i++) {
    if (line[i] !== '"') continue;
    let j = i + 1;
    while (j < line.length) {
      if (line[j] === '\\') {
        j += 2;
        continue;
      }
      if (line[j] === '"') {
        spans.push([i, j + 1]);
        i = j;
        break;
      }
      j++;
    }
    if (j >= line.length) break;
  }
  return spans;
}

function httpMatchIsAutolinkSafe(m) {
  if (!validUrl(m)) return false;
  try {
    return m === new URL(m).href;
  } catch {
    return false;
  }
}

function escapeBareHttpUrls(text) {
  let escaped = 0;
  const out = text.replace(BARE_HTTP, (m) => {
    if (httpMatchIsAutolinkSafe(m)) return m;
    escaped++;
    return m.replace('://', '\\://');
  });
  return { text: out, escaped };
}

function protectUrlsOutsideQuotes(line, addEscaped) {
  const held = [];
  const masked = line.replace(/`+[^`]*`+|!?\[[^\]]*\]\([^)\s]*(?:\s+"[^"]*")?\)|<[A-Za-z][A-Za-z0-9+.-]*:[^>\s]*>/g, (m) => {
    held.push(m);
    return `\u0000${held.length - 1}\u0000`;
  });
  const { text, escaped } = escapeBareHttpUrls(masked);
  addEscaped(escaped);
  return text.replace(/\u0000(\d+)\u0000/g, (_, i) => held[Number(i)]);
}

function protectUrlsOnLine(line, addEscaped) {
  const spans = findDoubleQuotedSpans(line);
  if (!spans.length) return protectUrlsOutsideQuotes(line, addEscaped);
  let out = '';
  let pos = 0;
  for (const [start, end] of spans) {
    out += protectUrlsOutsideQuotes(line.slice(pos, start), addEscaped);
    const quoted = line.slice(start, end);
    const { text: inner, escaped } = escapeBareHttpUrls(quoted.slice(1, -1));
    addEscaped(escaped);
    out += `"${inner}"`;
    pos = end;
  }
  out += protectUrlsOutsideQuotes(line.slice(pos), addEscaped);
  return out;
}

/**
 * A web address typed in prose becomes a link in Docusaurus (GitHub-style autolink), and an address that is not valid (a quoted
 * config line such as "uri: ${AUTH_URL:http://auth:8088}") makes the whole build fail. Such an address is written with its colon
 * escaped, so it shows as the text it is. Code, explicit links and <autolinks> are left alone. Returns { text, escaped }.
 */
export function protectUrls(body) {
  let fence = null;
  let escaped = 0;
  const addEscaped = (n) => { escaped += n; };
  const text = body.split('\n').map((line) => {
    if (fence) {
      const close = FENCE.exec(line);
      if (close && close[1][0] === fence[0] && close[1].length >= fence.length && line.trim() === close[1]) fence = null;
      return line;
    }
    const open = FENCE.exec(line);
    if (open) { fence = open[1]; return line; }
    return protectUrlsOnLine(line, addEscaped);
  }).join('\n');
  return { text, escaped };
}

/**
 * One page as a Docusaurus document: plain Markdown (the site is built with markdown.format "md"), raw HTML and comments made inert, links
 * pointed at the new places, the evidence line under the title, and a note that the page is a generated copy. The review banner is part of
 * the page body already and stays. Returns { path, text }.
 */
export function convertPage(page, {
  byRel, unresolved, workspace, commit, date, stamp, demoteNotes = new Map(), manifest = null,
  clickableCitations = true, local = null, gitlabHosts = [], presentation = 'site', glossary = null,
}) {
  const here = docPathOf(page.rel);
  const link = makeLinker(byRel, page.rel, {
    unresolved,
    onTarget: (target, frag) => ({ href: path.posix.relative(path.posix.dirname(here), docPathOf(target.rel)) + frag }),
  });
  // presentation "site" (the Docusaurus template): the review banner in the body is replaced by a short header, the footnotes become a
  // Sources section. presentation "plain" (the handover bundle, for a publisher aik does not know) keeps the banner, the evidence line
  // and the footnotes as footnotes, with clickable locators, so no markup beyond Markdown is added.
  const site = presentation === 'site';
  const reviewed = site && page.rel.startsWith('kb/') && page.rel !== LANDING_REL && page.rel !== SITE_ALL_PAGES && page.data;
  const neutral = neutraliseMarkdown(reviewed ? stripBanner(page.body) : page.body);
  const bodyText = site ? sourcesSection(neutral, { manifest, local, gitlabHosts, clickable: clickableCitations }) : linkifyFootnotes(neutral, manifest, { enabled: clickableCitations, local, gitlabHosts });
  let lines = rewriteLinks(protectUrls(bodyText).text, link, { fromRel: page.rel, demoteNotes }).replace(/^\n+/, '').split('\n');
  const meta = reviewed ? siteHeaderLines(page.data, page.body) : [evidenceLine(page.data)].filter(Boolean);
  if (meta.length) {
    const h1 = lines.findIndex((l, i) => i < 6 && /^# /.test(l));
    lines.splice(h1 >= 0 ? h1 + 1 : 0, 0, ...(h1 >= 0 ? ['', ...meta] : [...meta, '']));
  }
  // reader aids (lib/site-reader.mjs): summary box, procedure diagrams and step cards, glossary tips; site presentation only
  if (reviewed) {
    if (page.rel !== GLOSSARY_REL) lines = addGlossaryTips(lines, glossary);
    lines = addProcedureAids(lines);
    // under the review header: title, review line and details, then the summary box
    const h1 = lines.findIndex((l, i) => i < 6 && /^# /.test(l));
    const closing = lines.indexOf('</details>', h1);
    const at = meta.length && closing >= 0 && closing < h1 + meta.length + 4 ? closing + 1 : h1 + 1;
    lines.splice(at, 0, '', ...summaryBoxLines(page.data, page.body));
  }
  // the id is stated, not derived: Docusaurus drops a numeric prefix (0001-) from a file name, and the sidebar names pages by id
  const title = resolvePageTitle(page);
  const fm = ['---', `id: ${JSON.stringify(path.posix.basename(here, '.md'))}`, `title: ${JSON.stringify(title)}`];
  if (typeof page.data?.summary === 'string' && page.data.summary.trim()) fm.push(`description: ${JSON.stringify(page.data.summary.trim().slice(0, 300))}`);
  if (page.rel === 'kb/index.md') fm.push('slug: /');
  fm.push('---');
  let note = `*Generated from \`${page.rel}\` in the ${workspace} workspace at commit ${commit} on ${date}. This is a copy: do not edit it; edit the workspace and publish again.*`;
  if (stamp) note = `${note}\n\n*${stamp.line}*`;
  const hidden = stamp?.hidden ? `\n${stamp.hidden}` : '';
  return { path: here, text: `${fm.join('\n')}\n${lines.join('\n').replace(/\s*$/, '')}\n\n---\n\n${note}${hidden}\n` };
}

/**
 * Every internal Markdown link in the generated docs must resolve to another generated page.
 * Returns { from: doc path under docs/, href } for each remaining relative link.
 */
export function findBrokenInternalLinks(docs) {
  const published = new Set(docs.map((d) => d.path));
  const broken = [];
  const LINK = /(?<!!)\[[^\]]*\]\(([^)\s#]+)/g;
  let fence = null;
  for (const doc of docs) {
    for (const line of doc.text.split('\n')) {
      if (fence) {
        const close = FENCE.exec(line);
        if (close && close[1][0] === fence[0] && close[1].length >= fence.length && line.trim() === close[1]) fence = null;
        continue;
      }
      const open = FENCE.exec(line);
      if (open) { fence = open[1]; continue; }
      const masked = line.replace(/`+[^`]*`+/g, '');
      for (const m of masked.matchAll(LINK)) {
        const href = m[1];
        if (/^[A-Za-z][A-Za-z0-9+.-]*:/.test(href)) continue;
        let target = path.posix.normalize(path.posix.join(path.posix.dirname(doc.path), href));
        if (!target.endsWith('.md')) target += '.md';
        if (!published.has(target)) broken.push({ from: `docs/${doc.path}`, href });
      }
    }
  }
  return broken;
}

export function assertConvertedDocLinks(docs) {
  const broken = findBrokenInternalLinks(docs);
  if (!broken.length) return;
  const lines = broken.map((b) => `  - ${b.from}: link to ${b.href}`).join('\n');
  throw new Error(`Not publishing: ${broken.length} internal link(s) in the generated site do not resolve to a published page:\n${lines}`);
}

/** Docusaurus routes implied by generated docs (includes `slug: /` on the landing page). */
export function siteRoutesFromDocs(docs) {
  const routes = new Set(['/']);
  for (const doc of docs) {
    const head = doc.text.split('\n').slice(0, 12).join('\n');
    if (/^slug:\s*\/\s*$/m.test(head)) {
      routes.add('/');
      continue;
    }
    routes.add(`/${doc.path.replace(/\.md$/, '')}`);
  }
  return routes;
}

export function assertNavbarRoutes(navbar, docs) {
  if (!navbar?.length) return;
  const routes = siteRoutesFromDocs(docs);
  for (const item of navbar) {
    const [pathPart] = String(item.to ?? '').split('#');
    const norm = pathPart === '' || pathPart === '/' ? '/' : pathPart.replace(/\/$/, '');
    if (!routes.has(norm)) {
      throw new Error(`Not publishing: navbar item "${item.label}" points at ${item.to}, which is not a generated route (known: ${[...routes].sort().join(', ')})`);
    }
  }
}

/** Every page as a document, with a landing home page when kb/index.md is not published. */
export function convertPages(pages, {
  workspace, team, commit, date = today(), stamp, left = [], ws = null, siteUx = false,
  clickableCitations = true, field = null, profile = 'software', manifest = null, gitlabHosts = [], sitePlan = null, presentation = 'site',
} = {}) {
  let list = pages.slice().map((p) => ({ ...p, title: resolvePageTitle(p) }));
  let byRel = new Map(list.map((p) => [p.rel, p]));
  if (siteUx && ws) {
    const augmented = augmentPagesForSite(ws, list, left, { team, field, profile, plan: sitePlan });
    list = augmented.pages;
    byRel = new Map(list.map((p) => [p.rel, p]));
  } else if (!byRel.has('kb/index.md')) {
    const items = pages.map((p) => `- [${resolvePageTitle(p).replace(/[[\]]/g, '')}](${path.posix.relative('.', docPathOf(p.rel))})`).join('\n');
    const home = { rel: 'kb/index.md', title: 'Home', data: null, body: `# ${team} knowledge base\n\n${items}\n`, text: '' };
    list.unshift(home);
    byRel.set(home.rel, home);
  }
  const demoteNotes = unpublishedNoteMap(left);
  const unresolved = [];
  const manifestData = manifest ?? (ws && fs.existsSync(path.join(ws, 'sources', 'manifest.yaml')) ? loadManifest(ws, { check: false }) : null);
  const localData = ws && fs.existsSync(path.join(ws, '.aik', 'local.yaml')) ? loadLocal(ws) : null;
  const glossary = presentation === 'site' ? parseGlossary(byRel.get(GLOSSARY_REL)?.body) : null;
  let docs = list.map((p) => convertPage(p, {
    byRel, unresolved, workspace, commit, date, stamp, demoteNotes, manifest: manifestData, clickableCitations, local: localData, gitlabHosts, presentation, glossary,
  }));
  let splits = new Map();
  if (presentation === 'site') ({ docs, splits } = splitLongDocs(docs, { skip: new Set(['index.md', docPathOf(SITE_ALL_PAGES)]) }));
  const seen = new Set();
  for (const d of docs) { if (seen.has(d.path)) throw new Error(`two pages would both be published as docs/${d.path}`); seen.add(d.path); }
  assertConvertedDocLinks(docs);
  const navbar = siteUx ? buildSiteNavbar(list, { plan: sitePlan }) : [];
  if (siteUx) assertNavbarRoutes(navbar, docs);
  return { docs, pages: list, unresolved, navbar, splits };
}

// ---- the sidebar -------------------------------------------------------------------------------------------------------------------

/** Published roots other than kb/, in sidebar order. roles/ appears only when a team lists it in include. */
const OTHER_ROOTS = ['work', 'findings', 'roles'];
const titleCase = (s) => s.replace(/[-_]+/g, ' ').replace(/^./, (c) => c.toUpperCase());

/**
 * The sidebar: the home page, the knowledge base (pages in the order kb/index.md lists them, then the rest by name; folders become
 * categories). Folders other than kb/ (work/, findings/, roles/, when a team publishes them) are categories of their own.
 * With siteUx and a site plan (publish/site-plan.json) the menu is the plan's groups instead (lib/site-sidebar.mjs).
 */
export function buildSidebar(pages, { siteUx = false, profile = 'software', plan = null } = {}) {
  if (siteUx && plan) return buildPlanSidebar(pages, plan);
  if (siteUx) return buildNewcomerSidebar(pages, { profile });
  const index = pages.find((p) => p.rel === 'kb/index.md');
  const hasAllPages = pages.some((p) => p.rel === SITE_ALL_PAGES);
  const order = new Map();
  for (const m of (index?.body ?? '').matchAll(/\]\(([^)\s#]+\.md)/g)) {
    const rel = path.posix.normalize(path.posix.join('kb', m[1]));
    if (!order.has(rel)) order.set(rel, order.size);
  }
  const rank = (p) => order.get(p.rel) ?? 1e6;
  const sorted = (list) => list.slice().sort((a, b) => rank(a) - rank(b) || a.rel.localeCompare(b.rel));
  const tree = (list, depth) => {
    const files = [];
    const folders = new Map();
    for (const p of list) {
      const parts = docPathOf(p.rel).split('/');
      if (parts.length - 1 <= depth) files.push(p);
      else { const f = parts[depth]; if (!folders.has(f)) folders.set(f, []); folders.get(f).push(p); }
    }
    return [
      ...sorted(files).map((p) => docIdOf(p.rel)),
      ...[...folders].sort((a, b) => a[0].localeCompare(b[0])).map(([f, ps]) => ({ type: 'category', label: titleCase(f), collapsed: true, items: tree(ps, depth + 1) })),
    ];
  };
  const group = (pred) => pages.filter((p) => p.rel !== 'kb/index.md' && pred(p));
  const out = ['index', ...(hasAllPages ? ['aik-all-pages'] : [])];
  const kb = group((p) => p.rel.startsWith('kb/') && p.rel !== SITE_ALL_PAGES);
  if (kb.length) out.push({ type: 'category', label: 'Knowledge base', collapsed: false, items: tree(kb, 0) });
  for (const top of OTHER_ROOTS) {
    const ps = group((p) => p.rel.startsWith(`${top}/`));
    if (ps.length) out.push({ type: 'category', label: titleCase(top), collapsed: true, items: tree(ps, 1) });
  }
  return out;
}

// ---- the settings file -------------------------------------------------------------------------------------------------------------

/**
 * aik-site.json, the one settings file the template reads. A preview ("local") is served from the site root of localhost; a deployment
 * ("deploy") gets the address GitHub Pages will use, from the workspace's git remote: https://<owner>.github.io/<repo>/, or the site root
 * when the repository is <owner>.github.io. Returns null for a deployment when the remote is not a github.com repository.
 */
export function siteSettings({ team, workspace, commit, remote, mode = 'local', date = today(), tagline, navbar = [] }) {
  const r = parseRemote(remote);
  const github = r && r.host === 'github.com' ? r : null;
  if (mode === 'deploy' && !github) return null;
  const root = github && mode === 'deploy' && github.name === `${github.owner}.github.io`;
  return {
    title: `${team} knowledge base`,
    tagline: tagline ?? `Generated from the ${workspace} workspace`,
    url: mode === 'deploy' ? `https://${github.owner}.github.io` : 'http://localhost:3000',
    baseUrl: mode === 'deploy' && !root ? `/${github.name}/` : '/',
    organizationName: github?.owner ?? workspace,
    projectName: github?.name ?? workspace,
    footer: `Generated by aik from the ${workspace} workspace at commit ${commit} on ${date}. This is a copy: edit the workspace, not this site.`,
    generated: date,
    commit,
    workspace,
    team,
    navbar,
  };
}

// ---- the template: choosing it, fetching it, checking it -------------------------------------------------------------------------

const aikHomeDir = (env = process.env) => (env.AIK_HOME ? path.resolve(env.AIK_HOME) : path.join(os.homedir(), '.aik'));

/** What a person typed (or passed to --template) as a template choice. */
export function parseChoice(text, ws) {
  const s = String(text ?? '').trim();
  if (s === '' || s === 'default') return 'default';
  if (s.startsWith('-')) throw new Error(`"${s}" is not a template`);
  if (isRepoUrl(s)) return { repo: s };
  if (/^(\.{0,2}\/|~)/.test(s) || (ws && fs.existsSync(path.resolve(ws, s)))) return { path: s };
  if (/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(s)) return { repo: s };
  throw new Error(`"${s}" is not a template: give a GitHub repository (owner/name), a folder, or nothing for the bundled default`);
}

export const choiceLabel = (c) => (c === 'default' ? 'the bundled default template' : c.repo ? `the template repository ${c.repo}${c.commit ? ` at ${c.commit.slice(0, 7)}` : ''}` : `the template folder ${c.path}`);

function repoUrlOf(repo) {
  if (isRepoUrl(repo)) {
    if (/^https:\/\/[^/@\s]+@/.test(repo) || /^ssh:\/\/[^/@\s]*:[^/@\s]*@/.test(repo)) throw new Error('the template address carries a user name, password or token; aik never stores one. Use an address without it');
    return repo;
  }
  return `https://github.com/${repo}.git`;
}

/** The command runner of this module: tests replace it. Returns { status, stdout, stderr, error }. */
export function defaultRun(cmd, args, { cwd, env, stdio } = {}) {
  const r = spawnSync(cmd, args, { cwd, env: { ...process.env, ...env }, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024, timeout: 30 * 60 * 1000, stdio });
  return { status: r.status, stdout: r.stdout ?? '', stderr: r.stderr ?? '', error: r.error };
}

function mustRun(run, cmd, args, opts, what) {
  const r = run(cmd, args, opts);
  if (r.error?.code === 'ENOENT') throw new Error(`${cmd} is not installed or not on PATH${cmd === 'npm' ? ' (install Node.js 20 or newer: https://nodejs.org)' : ''}`);
  if (r.status !== 0) throw new Error(`${what} failed: ${String(r.stderr || r.stdout).trim().split('\n').slice(-6).join('\n')}`);
  return r.stdout;
}

/**
 * The folder holding the chosen template. "default" is the one in the workspace (.aik/publishers/docusaurus/default); a folder is used as
 * it is; a repository is cloned with the person's own git into the aik home cache and checked out at the pinned commit (the first
 * time, at its current head, which is returned so it can be recorded). Returns { dir, choice } with the commit filled in.
 */
export function materialiseTemplate(ws, choice, { run = defaultRun, env = process.env, tty = false } = {}) {
  if (choice === 'default') return { dir: safeJoin(ws, BUNDLED_TEMPLATE), choice };
  if (choice.path) {
    const dir = path.resolve(ws, choice.path.replace(/^~(?=\/|$)/, os.homedir()));
    if (!fs.existsSync(dir) || !fs.statSync(dir).isDirectory()) throw new Error(`the template folder ${choice.path} does not exist (relative paths are from the workspace)`);
    return { dir, choice };
  }
  const url = repoUrlOf(choice.repo);
  const slug = url.replace(/^[a-z+]+:\/\//i, '').replace(/^[^/@]*@/, '').replace(/\.git$/i, '').replace(/[^A-Za-z0-9._-]+/g, '--').slice(0, 100);
  const dir = path.join(aikHomeDir(env), 'templates', slug);
  const gitEnv = tty ? {} : { GIT_TERMINAL_PROMPT: '0' };
  if (!fs.existsSync(path.join(dir, '.git'))) {
    fs.mkdirSync(path.dirname(dir), { recursive: true });
    fs.rmSync(dir, { recursive: true, force: true });
    mustRun(run, 'git', ['clone', '--quiet', '--', url, dir], { env: gitEnv }, `cloning the template ${choice.repo}`);
  }
  let commit = choice.commit;
  if (commit) {
    if (run('git', ['-C', dir, 'cat-file', '-e', `${commit}^{commit}`], {}).status !== 0) mustRun(run, 'git', ['-C', dir, 'fetch', '--quiet', 'origin'], { env: gitEnv }, `fetching the template ${choice.repo}`);
    if (run('git', ['-C', dir, 'cat-file', '-e', `${commit}^{commit}`], {}).status !== 0) throw new Error(`the template ${choice.repo} has no commit ${commit}, the one this workspace pinned. Choose it again with --template ${choice.repo} to pin its current head`);
  } else commit = mustRun(run, 'git', ['-C', dir, 'rev-parse', 'HEAD'], {}, `reading the template ${choice.repo}`).trim();
  mustRun(run, 'git', ['-C', dir, 'checkout', '--quiet', '--detach', commit], {}, `checking out the template ${choice.repo}`);
  return { dir, choice: { repo: choice.repo, commit } };
}

/** What must be true before aik can build, as plain sentences (empty when fine). Optional aik hooks are added at staging time. */
export function templateProblems(dir) {
  if (!fs.existsSync(dir) || !fs.statSync(dir).isDirectory()) return [`${dir} is not a folder`];
  const problems = [];
  const text = (names) => { const f = names.find((n) => fs.existsSync(path.join(dir, n))); return f ? { name: f, text: fs.readFileSync(path.join(dir, f), 'utf8') } : null; };
  let pkg = null;
  try { pkg = JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8')); } catch { problems.push('package.json is missing or is not valid JSON'); }
  if (pkg) {
    if (typeof pkg.scripts?.build !== 'string') problems.push('package.json has no "build" script (it must build the site into build/, as "docusaurus build" does)');
    if (!pkg.dependencies?.['@docusaurus/core'] && !pkg.devDependencies?.['@docusaurus/core']) problems.push('package.json does not depend on @docusaurus/core');
  }
  const config = text(CONFIG_FILES);
  if (!config) problems.push(`no docusaurus.config file (${CONFIG_FILES.join(', ')})`);
  else if (!hasDocsPlugin(config.text)) {
    problems.push(`${config.name} has no docs plugin (use @docusaurus/preset-classic with docs, or @docusaurus/plugin-content-docs): aik publishes knowledge-base pages as documentation`);
  }
  const analysis = analyseTemplate(dir);
  const skipDirs = new Set([...NOT_COPIED, analysis.docsPath]);
  let total = 0;
  for (const rel of walk(dir, { skipDirs: [...skipDirs] })) total += fs.statSync(path.join(dir, rel)).size;
  if (total > MAX_TEMPLATE_BYTES) problems.push(`the template is larger than ${MAX_TEMPLATE_BYTES / 1024 / 1024} MB (without node_modules and build)`);
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) if (ent.isSymbolicLink()) problems.push(`${ent.name} is a symbolic link (symbolic links are not followed)`);
  return problems;
}

export function assertTemplate(dir, label) {
  const problems = templateProblems(dir);
  if (problems.length) throw new Error(`${label} cannot be used for aik publish site:\n${problems.map((p) => `  - ${p}`).join('\n')}\nNeeds a Docusaurus 3 project with package.json, a build script, @docusaurus/core, and a config that enables docs. See .aik/publishers/docusaurus.md.`);
}

export { analyseTemplate };

/** Record the chosen template under the site entry of publish: in aik.config.yaml (the schema allows "default", or { repo, commit } or { path }). */
export function recordTemplate(ws, choice) {
  const file = path.join(ws, 'aik.config.yaml');
  const before = fs.readFileSync(file, 'utf8');
  const publish = (readYamlFile(file).publish ?? []).filter(Boolean).map((e) => ({ ...e }));
  let entry = publish.find((e) => e.target === 'site');
  if (!entry) { entry = { target: 'site' }; publish.push(entry); }
  entry.template = choice;
  fs.writeFileSync(file, replaceTopLevelBlock(before, 'publish', stringify({ publish })));
  try { loadConfig(ws); } catch (e) { fs.writeFileSync(file, before); throw new Error(`recording the template would leave aik.config.yaml invalid: ${e.message}`); }
}

// ---- the working folder and the build ----------------------------------------------------------------------------------------------

const RESERVED = ['kb', 'roles', 'sources', 'work', 'findings', 'scripts', 'templates', '.git', '.cursor', '.github', 'publish'];

/** Where the site is assembled and built. Inside the workspace it must not be the workspace's own content; outside it anything not holding other files. */
export function siteDir(ws, outArg) {
  const out = outArg ?? DEFAULT_SITE_DIR;
  const abs = path.resolve(ws, out);
  if (isInside(ws, abs)) {
    const rel = path.relative(ws, abs).split(path.sep);
    const managed = ['skills', 'adapters', 'publishers', 'schema', 'docs', 'explore', 'verify', 'backup'];
    if (rel[0] === '' || RESERVED.includes(rel[0]) || (rel[0] === '.aik' && (rel.length < 2 || managed.includes(rel[1])))) throw new Error(`"${out}" is part of the workspace itself; pick another output folder (the default is ${DEFAULT_SITE_DIR})`);
  }
  if (fs.existsSync(abs)) {
    if (!fs.statSync(abs).isDirectory()) throw new Error(`${out} exists and is not a folder`);
    const entries = fs.readdirSync(abs);
    if (entries.length && !entries.includes(SITE_MARKER)) throw new Error(`${out} already has files that a publish did not create. Choose an empty or new folder with --out, or remove it yourself.`);
  }
  return abs;
}

/**
 * Put the template and the generated content in the working folder. Whatever an earlier run copied is replaced; node_modules, build and
 * the install marker are kept, so a second run does not install again.
 */
export function assembleSite(workdir, templateDir, { docs, sidebar, settings }) {
  const analysis = analyseTemplate(templateDir);
  const docsDir = analysis.docsPath;
  const skipCopy = new Set([...NOT_COPIED, docsDir]);
  fs.mkdirSync(workdir, { recursive: true });
  for (const name of fs.readdirSync(workdir)) if (!KEEP_IN_WORKDIR.has(name)) fs.rmSync(path.join(workdir, name), { recursive: true, force: true });
  fs.rmSync(path.join(workdir, 'build'), { recursive: true, force: true });
  writeFileEnsured(path.join(workdir, SITE_MARKER), 'Created by "aik publish site". This folder is generated: do not edit it; edit the workspace and publish again. Everything except node_modules is replaced on every run.\n');
  for (const rel of walk(templateDir, { skipDirs: [...skipCopy] })) {
    if (skipCopy.has(rel.split('/')[0])) continue;
    const dest = safeJoin(workdir, rel);
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.copyFileSync(path.join(templateDir, rel), dest);
  }
  for (const d of withServicePagination(docs, sidebar)) writeFileEnsured(safeJoin(workdir, docsDir, d.path), d.text);
  writeFileEnsured(path.join(workdir, GENERATED.sidebar), `${JSON.stringify(sidebar, null, 2)}\n`);
  writeFileEnsured(path.join(workdir, GENERATED.settings), `${JSON.stringify(settings, null, 2)}\n`);
  adaptTemplateInWorkdir(workdir, analysis);
  ensureOfflineSearch(workdir, analysis);
}

const installKey = (workdir) => crypto.createHash('sha256').update(['package.json', 'package-lock.json'].map((f) => (fs.existsSync(path.join(workdir, f)) ? fs.readFileSync(path.join(workdir, f), 'utf8') : '')).join('\0')).digest('hex');

/** npm install (only when package.json changed or node_modules is missing), then npm run build. Returns { installed, output } and throws with the tail of npm's output on failure. */
export function buildSite(workdir, { run = defaultRun, log = () => {}, buildEnv = {} } = {}) {
  const key = installKey(workdir);
  const marker = path.join(workdir, '.aik-install');
  const installed = !(fs.existsSync(path.join(workdir, 'node_modules')) && fs.existsSync(marker) && fs.readFileSync(marker, 'utf8') === key);
  if (installed) {
    log('Installing the site\'s dependencies with npm (the first run takes about a minute; later runs skip this)...');
    mustRun(run, 'npm', ['install', '--no-audit', '--no-fund'], { cwd: workdir }, 'npm install');
    fs.writeFileSync(marker, key);
  }
  log('Building the site...');
  const r = run('npm', ['run', 'build'], { cwd: workdir, env: { ...buildEnv, CI: 'true' } });
  if (r.error?.code === 'ENOENT') throw new Error('npm is not installed or not on PATH (install Node.js 20 or newer: https://nodejs.org)');
  const output = `${r.stdout}\n${r.stderr}`;
  if (r.status !== 0) throw new Error(`the site build failed (npm run build); the site was not published:\n${output.trim().split('\n').slice(-30).join('\n')}`);
  if (!fs.existsSync(path.join(workdir, 'build', 'index.html'))) throw new Error('the build finished without build/index.html: the template must build into build/ (Docusaurus does)');
  return { installed, output };
}

/** Benign npm notices (for example minimum-release-age from a template's .npmrc) — not site build failures. */
export function isBenignNpmOutputLine(line) {
  return /npm warn/i.test(line) && /unknown project config/i.test(line) && /minimum-release-age/i.test(line);
}

/** The warnings of a Docusaurus build that matter to a reader of the site: broken links and anything else it flagged. */
export function buildWarnings(output) {
  const out = [];
  const lines = String(output).split('\n');
  lines.forEach((l, i) => {
    if (isBenignNpmOutputLine(l)) return;
    if (/\[WARNING\]/.test(l) && !/deprecated/i.test(`${l} ${lines[i + 1] ?? ''}`)) out.push(l.replace(/^.*?\[WARNING\]\s*/, '').trim());
    if (/-> linking to /.test(l)) out.push(`broken link ${l.trim()} (${(lines[i - 1] ?? '').trim()})`);
  });
  return [...new Set(out)].slice(0, 20);
}

export const countPages = (buildDir) => walk(buildDir).filter((f) => f.endsWith('.html') && f !== '404.html').length;
