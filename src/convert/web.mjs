// A web page a person named -> one Markdown leaf. The address is checked and the page fetched by the url adapter's own rules
// (engine/scripts/adapters/url.mjs: https only, no credentials, no private addresses, size limit, secrets refuse the page);
// here the page is converted to Markdown, and personal data is REPORTED, not refused (the page is brought in).
import { fetchPage, decode, scanFetched, describePersonalData } from '../../engine/scripts/adapters/url.mjs';
import { htmlToMarkdown } from './html.mjs';
import { convertPdf } from './pdf.mjs';
import { frame, notRead } from './util.mjs';

/** A file-name-safe stem for a URL: host and path, lower case, hyphens. */
export function urlStem(url) {
  const u = new URL(url);
  const raw = `${u.hostname}${u.pathname === '/' ? '' : u.pathname}`;
  return raw.toLowerCase().replace(/\.(html?|php|aspx?)$/, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60) || 'web-page';
}

/**
 * @param {string} url
 * @param {{ fetchImpl?: Function, allowLoopbackHttp?: boolean }} opts  test hooks of the url adapter; the command line sets neither
 */
export async function convertUrl(url, opts = {}) {
  let page;
  try { page = await fetchPage(url, opts); } catch (e) { return notRead(url, 'web', String(e.message).split('\n')[0], { failed: true, refused: true }); }
  const kind = page.contentType;
  if (/application\/pdf/.test(kind)) {
    const r = await convertPdf({ name: url, buffer: page.buffer });
    if (r.status !== 'converted') return r;
    // the text taken out of the PDF is scanned like a page: a secret refuses it, personal data is reported
    const scanned = scanFetched(r.markdown);
    if (scanned.secrets.length) return notRead(url, 'web', `the PDF contains a secret (${scanned.secrets.join(', ')}); refused. Nothing was written`, { failed: true, refused: true });
    const found = describePersonalData(scanned.personal, 'this PDF');
    return { ...r, format: 'web-pdf', notes: [...(r.notes ?? []), ...(found ? [found] : [])], meta: { ...r.meta, source_url: page.finalUrl } };
  }
  const isHtml = /html/.test(kind);
  if (!isHtml && !/^text\/(plain|markdown)/.test(kind)) {
    return notRead(url, 'web', `the address returns ${kind || 'an unknown content type'}, which aik cannot read from a link. Download the file and add it from disk`);
  }
  const text = decode(page.buffer, kind);
  const scan = scanFetched(text);
  if (scan.secrets.length) return notRead(url, 'web', `the page contains a secret (${scan.secrets.join(', ')}); refused. Nothing was written`, { failed: true, refused: true });
  const notes = [];
  const personal = describePersonalData(scan.personal, 'this page');
  if (personal) notes.push(personal);
  let body = text.replace(/\r\n?/g, '\n');
  let title = null;
  let gaps = [];
  if (isHtml) {
    const r = await htmlToMarkdown(text, { baseUrl: page.finalUrl });
    if (!r.markdown.trim()) return notRead(url, 'web', 'the page has no text that could be read (it may build its content with JavaScript, which aik does not run). Save the page as PDF and add that', { gaps: r.gaps });
    body = r.markdown;
    title = r.title;
    gaps = r.gaps;
    notes.push(...r.notes);
  }
  return {
    name: url, format: 'web', status: 'converted', gaps, notes,
    meta: { source_url: page.finalUrl, ...(page.etag ? { etag: page.etag } : {}), ...(page.lastModified ? { last_modified: page.lastModified } : {}) },
    personal: scan.personal.map((p) => ({ kind: p.kind, lines: p.lines.length })),
    markdown: frame({ name: page.finalUrl, label: 'web page', title, body, gaps }),
  };
}
