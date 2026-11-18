// Fetch an https page that a person named, and bring its text in.
//
// Rules, in the order they apply: https only; a URL with a user name or password is refused; a host that is this machine or a
// private network address is refused (also after every redirect); the page is read up to a size limit; a page that contains a
// secret (a token, a private key) is refused whole. Personal data (an e-mail address, a phone number) does NOT refuse the page:
// it is brought in and reported (kind and line, never the value) for a person to decide, the same way `aik ingest scan` reports.
//
// This file has no dependencies, so a workspace can run it alone. An HTML page is turned into Markdown by the converter in the
// engine when `aik` runs this (AIK_ENGINE_ROOT names the engine); without it the page text is stored as fetched.
import { createHash } from 'node:crypto';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { findSecrets } from '../lib/adapters.mjs';
import { personalDataKinds } from '../lib/personal-data.mjs';

export const MAX_PAGE_BYTES = 10 * 1024 * 1024;
const MAX_REDIRECTS = 5;

function hasCredentials(url) {
  try {
    const u = new URL(url);
    return Boolean(u.username || u.password);
  } catch { return true; }
}

const isLoopbackName = (h) => h === 'localhost' || h.endsWith('.localhost') || h === '::1' || /^127\.\d+\.\d+\.\d+$/.test(h);

/** True for a host that is this machine or on a private network, by name or address literal (no DNS lookup is made). */
export function isPrivateHost(hostname) {
  const h = String(hostname).toLowerCase().replace(/^\[|\]$/g, '').replace(/\.$/, '');
  if (isLoopbackName(h) || h.endsWith('.local') || h.endsWith('.internal') || h.endsWith('.localdomain') || !h.includes('.') && !h.includes(':')) return true;
  const v4 = /^(?:::ffff:)?(\d+)\.(\d+)\.(\d+)\.(\d+)$/.exec(h);
  if (v4) {
    const [a, b] = [Number(v4[1]), Number(v4[2])];
    return a === 0 || a === 10 || a === 127 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127) || a >= 224;
  }
  if (h.includes(':')) return /^(fc|fd|fe[89ab])/.test(h) || h === '::' || h.startsWith('::ffff:');
  return false;
}

/**
 * Throws an Error whose message says why `url` may not be fetched. `allowLoopbackHttp` is for tests only: it lets a plain-http
 * address of this machine through (a local test server); nothing in the command line sets it.
 */
export function assertFetchable(url, { allowLoopbackHttp = false } = {}) {
  let u;
  try { u = new URL(url); } catch { throw new Error(`"${url}" is not a web address`); }
  const testOnly = allowLoopbackHttp && u.protocol === 'http:' && isLoopbackName(u.hostname.toLowerCase().replace(/^\[|\]$/g, ''));
  if (u.protocol !== 'https:' && !testOnly) throw new Error('url ingest accepts only https:// URLs');
  if (hasCredentials(url)) throw new Error('credentialed URLs are refused: export the page and use aik ingest folder');
  if (!testOnly && isPrivateHost(u.hostname)) throw new Error('addresses on this machine or a private network are refused');
  return u;
}

/** Secrets (refuse) and personal data (report) in fetched text. Never returns a value, only what kind and which line. */
export function scanFetched(text) {
  const secrets = findSecrets(text, 'body').map((h) => h.why);
  const byKind = new Map();
  text.split('\n').forEach((line, i) => {
    for (const kind of personalDataKinds(line)) {
      const e = byKind.get(kind) ?? { kind, lines: [] };
      e.lines.push(i + 1);
      byKind.set(kind, e);
    }
  });
  return { secrets: [...new Set(secrets)], personal: [...byKind.values()] };
}

/** The one sentence that reports personal data in a page, or null. */
export function describePersonalData(personal, where = 'the fetched page') {
  if (!personal.length) return null;
  const parts = personal.map((p) => `${p.lines.length} line${p.lines.length === 1 ? '' : 's'} with ${p.kind === 'phone number' ? 'a phone number' : 'an e-mail address'}`);
  const at = personal.flatMap((p) => p.lines).sort((a, b) => a - b).slice(0, 5).join(', ');
  return `personal data found in ${where}: ${parts.join(', ')} (page text lines ${at}; values not shown). It was brought in. A person decides whether it may stay: look at the normalized file, and remove it by fixing the source and ingesting again. See \`aik ingest scan\``;
}

async function readCapped(res, max) {
  if (res.body && typeof res.body.getReader === 'function') {
    const reader = res.body.getReader();
    const chunks = [];
    let size = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.length;
      if (size > max) { await reader.cancel().catch(() => {}); throw new Error(`the page is larger than ${max / 1048576} MB`); }
      chunks.push(Buffer.from(value));
    }
    return Buffer.concat(chunks);
  }
  const text = await res.text(); // a stand-in without a stream (tests)
  if (Buffer.byteLength(text) > max) throw new Error(`the page is larger than ${max / 1048576} MB`);
  return Buffer.from(text);
}

/**
 * GET a page, following up to 5 redirects and re-checking every address on the way.
 * @returns {Promise<{ buffer: Buffer, contentType: string, finalUrl: string, etag?: string, lastModified?: string }>}
 */
export async function fetchPage(url, { fetchImpl = (...a) => globalThis.fetch(...a), allowLoopbackHttp = false, timeoutMs = 30000, maxBytes = MAX_PAGE_BYTES } = {}) {
  let current = url;
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    assertFetchable(current, { allowLoopbackHttp });
    const res = await fetchImpl(current, { redirect: 'manual', signal: AbortSignal.timeout(timeoutMs), headers: { accept: 'text/html,text/plain,text/markdown,application/pdf;q=0.8', 'user-agent': 'aik (knowledge-base ingest)' } });
    if (res.status >= 300 && res.status < 400 && res.headers?.get?.('location')) {
      current = new URL(res.headers.get('location'), current).href;
      continue;
    }
    if (!res.ok) throw new Error(`fetch failed: HTTP ${res.status ?? '?'}`);
    const buffer = await readCapped(res, maxBytes);
    return {
      buffer,
      contentType: String(res.headers.get('content-type') ?? '').toLowerCase(),
      finalUrl: current,
      etag: res.headers.get('etag') ?? undefined,
      lastModified: res.headers.get('last-modified') ?? undefined,
    };
  }
  throw new Error(`more than ${MAX_REDIRECTS} redirects`);
}

export const decode = (buffer, contentType = '') => {
  const charset = /charset=([\w-]+)/.exec(contentType)?.[1];
  try { return new TextDecoder(charset ?? 'utf-8').decode(buffer).replace(/^\uFEFF/, ''); } catch { return buffer.toString('utf8'); }
};

async function htmlConverter() {
  const root = process.env.AIK_ENGINE_ROOT;
  if (!root || !path.isAbsolute(root)) return null;
  try { return (await import(pathToFileURL(path.join(root, 'src', 'convert', 'html.mjs')).href)).htmlToMarkdown; } catch { return null; }
}

export async function ingest({ input: url, guard }) {
  const page = await fetchPage(url);
  const text = decode(page.buffer, page.contentType);
  const scan = scanFetched(text);
  if (scan.secrets.length) throw new Error(`the page contains a secret (${scan.secrets.join(', ')}); refused. Nothing was written`);
  const notes = [];
  const personal = describePersonalData(scan.personal);
  if (personal) notes.push(personal);
  let body = text.replace(/\r\n?/g, '\n');
  let title = 'Fetched page';
  if (/html/.test(page.contentType)) {
    const toMarkdown = await htmlConverter();
    if (toMarkdown) {
      try {
        const r = await toMarkdown(text, { baseUrl: page.finalUrl });
        body = r.markdown;
        title = r.title ?? title;
        notes.push(...r.notes, ...r.gaps.map((g) => `not carried over: ${g}`));
      } catch (e) { notes.push(`the page could not be converted to Markdown (${String(e.message).split('\n')[0]}); the page text was stored as fetched`); }
    } else notes.push('stored as fetched: run this through `aik` (not the script alone) to convert an HTML page to Markdown');
  }
  const markdown = `# ${title}\n\n${body}`;
  if (guard) guard(markdown);
  const contentHash = createHash('sha256').update(text).digest('hex');
  return {
    markdown,
    metadata: {
      location: url,
      contentHash,
      modified: page.lastModified ? page.lastModified.slice(0, 10) : undefined,
      source_url: url,
      etag: page.etag,
      last_modified: page.lastModified,
    },
    notes,
  };
}
