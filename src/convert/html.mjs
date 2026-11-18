// HTML -> Markdown. Used for .html files, web pages, and as the second half of the Word converter.
//
// A web page is first cut down to its article with Mozilla Readability (navigation, banners and footers go), but only when that keeps
// most of the page's text; a page that is not an article (a reference page, a dashboard export) is kept whole, so nothing a person
// exported is dropped on a guess. Tables stay tables. Images, frames and media cannot be read: each one is counted and reported.
import { need, mdTable, plural } from './util.mjs';

const CHROME = 'script, style, noscript, template';
const MEDIA = new Set(['iframe', 'video', 'audio', 'object', 'embed', 'canvas']);
/** Readability result is used when it keeps at least this share of the page's text. */
const KEEP_SHARE = 0.6;

const squash = (s) => String(s ?? '').replace(/\s+/g, ' ').trim();

async function libs() {
  const [{ parseHTML }, readability, turndown] = await Promise.all([need('linkedom'), need('@mozilla/readability'), need('turndown')]);
  return { parseHTML, Readability: readability.Readability, TurndownService: turndown.default ?? turndown };
}

const SCHEME = /^([a-z][a-z0-9+.-]*):/i;
const SAFE_SCHEMES = new Set(['https', 'http', 'mailto']);

/**
 * Every link and picture address is made safe, with or without a base address: anything with a scheme other than https, http or
 * mailto (javascript:, data:, file:, vbscript:, ...) is removed, and the rest is made absolute when there is a base. Characters a browser
 * ignores inside a scheme (tabs, line breaks, spaces) are ignored here too, so `java\tscript:` is not a way round.
 */
function cleanLinks(document, baseUrl) {
  const fix = (el, attr) => {
    const v = el.getAttribute(attr);
    if (!v) return;
    const probe = v.replace(/[\u0000-\u0020\u007f-\u009f]/g, '');
    const scheme = SCHEME.exec(probe)?.[1];
    if (scheme && !SAFE_SCHEMES.has(scheme.toLowerCase())) { el.removeAttribute(attr); return; }
    if (!baseUrl || probe.startsWith('#')) return;
    try {
      const u = new URL(probe, baseUrl);
      if (SAFE_SCHEMES.has(u.protocol.slice(0, -1))) el.setAttribute(attr, u.href); else el.removeAttribute(attr);
    } catch { el.removeAttribute(attr); }
  };
  for (const a of Array.from(document.querySelectorAll('a[href], area[href]'))) fix(a, 'href');
  for (const i of Array.from(document.querySelectorAll('img[src]'))) fix(i, 'src');
}

/** One Turndown service with table support and counters for what cannot be carried over. */
function makeService(TurndownService, counts) {
  const base = () => new TurndownService({ headingStyle: 'atx', codeBlockStyle: 'fenced', bulletListMarker: '-', emDelimiter: '_', hr: '---' });
  const cellService = base();
  cellService.remove(['script', 'style']);
  const svc = base();
  svc.remove(['script', 'style', 'noscript', 'template']);
  const img = {
    filter: 'img',
    replacement: (_c, node) => {
      counts.images += 1;
      const alt = squash(node.getAttribute?.('alt'));
      return alt ? `[Image: ${alt}]` : '[Image]';
    },
  };
  svc.addRule('img', img);
  cellService.addRule('img', img);
  const media = {
    filter: (node) => MEDIA.has(String(node.nodeName).toLowerCase()),
    replacement: (_c, node) => {
      const kind = String(node.nodeName).toLowerCase();
      counts.media[kind] = (counts.media[kind] ?? 0) + 1;
      return `[Embedded ${kind}]`;
    },
  };
  svc.addRule('media', media);
  cellService.addRule('media', media);
  svc.addRule('table', {
    filter: 'table',
    replacement: (_c, node) => {
      const rows = [];
      for (const tr of Array.from(node.querySelectorAll('tr'))) {
        // a nested table's rows belong to the inner table's own cell; take only this table's rows
        if (tr.closest('table') !== node) continue;
        const cells = [];
        for (const c of Array.from(tr.children)) {
          const n = String(c.nodeName).toLowerCase();
          if (n !== 'td' && n !== 'th') continue;
          const span = Number(c.getAttribute('colspan') ?? 1);
          const rowspan = Number(c.getAttribute('rowspan') ?? 1);
          if (span > 1 || rowspan > 1) counts.merged += 1;
          cells.push(cellService.turndown(c.innerHTML).replace(/\s*\n+\s*/g, ' '));
          for (let i = 1; i < (Number.isFinite(span) ? Math.min(span, 50) : 1); i++) cells.push('');
        }
        if (cells.length) rows.push(cells);
      }
      return `\n\n${mdTable(rows)}\n\n`;
    },
  });
  return svc;
}

/**
 * @param {string} html
 * @param {{ baseUrl?: string, wholePage?: boolean }} opts  wholePage: never cut to the article (a Word file, a local export)
 * @returns {Promise<{ markdown: string, title: string|null, gaps: string[], notes: string[], meta: object }>}
 */
export async function htmlToMarkdown(html, { baseUrl, wholePage = false } = {}) {
  const { parseHTML, Readability, TurndownService } = await libs();
  // a fragment (what the Word converter makes) has no <body>: give it one so every input is parsed the same way
  if (!/<(html|body)[\s>]/i.test(html)) html = `<!doctype html><html><body>${html}</body></html>`;
  const parse = () => {
    const { document } = parseHTML(html);
    for (const el of document.querySelectorAll(CHROME)) el.remove();
    cleanLinks(document, baseUrl);
    return document;
  };
  const full = parse();
  const bodyText = squash(full.body?.textContent ?? full.documentElement?.textContent ?? '');
  const title = squash(full.querySelector('title')?.textContent) || null;
  const lang = full.documentElement?.getAttribute?.('lang') ?? undefined;
  const published = full.querySelector('meta[property="article:published_time"], meta[name="date"]')?.getAttribute('content') ?? undefined;

  const notes = [];
  let articleHtml = null;
  let articleTitle = null;
  if (!wholePage && bodyText.length > 0) {
    try {
      const article = new Readability(parse(), { keepClasses: false }).parse();
      const articleText = squash(article?.textContent);
      if (article && articleText.length >= KEEP_SHARE * bodyText.length) {
        articleHtml = article.content;
        articleTitle = squash(article.title) || null;
        if (articleText.length < bodyText.length) notes.push('navigation, menus and page footer were removed; the article text was kept');
      } else if (article) {
        notes.push('the page does not look like one article, so the whole page text was kept');
      }
    } catch { notes.push('the page could not be cut down to its article, so the whole page text was kept'); }
  }
  const counts = { images: 0, media: {}, merged: 0 };
  const svc = makeService(TurndownService, counts);
  let md = svc.turndown(articleHtml ?? full.body?.innerHTML ?? html).replace(/\n{3,}/g, '\n\n').trim();
  const pageTitle = articleTitle ?? title;
  // the title is added as the first heading; drop a first heading that repeats it
  if (pageTitle) md = md.replace(new RegExp(`^#{1,2} ${pageTitle.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*\\n+`), '');

  const gaps = [];
  if (counts.images) gaps.push(`${plural(counts.images, 'image')} not read (text inside pictures is not extracted; the alt text is kept where there is one)`);
  for (const [kind, n] of Object.entries(counts.media)) gaps.push(`${plural(n, `embedded ${kind}`, `embedded ${kind}s`)} not read (${kind === 'iframe' || kind === 'object' || kind === 'embed' ? 'content from another page or file' : 'no text can be taken from it'})`);
  if (counts.merged) gaps.push(`${plural(counts.merged, 'merged table cell')}: a merged value sits in its first cell only`);
  return { markdown: md, title: pageTitle, gaps, notes, meta: { ...(lang ? { lang } : {}), ...(published ? { published } : {}) } };
}
