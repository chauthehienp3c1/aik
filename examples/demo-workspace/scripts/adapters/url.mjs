// Fetch an https page that a person named, and bring its text in.
//
// Rules, in the order they apply: https only; a URL with a user name or password is refused; a host that is this machine or on a private
// network is refused, by name, by address literal AND by what the name resolves to (every address of the answer must be globally
// routable); the connection is made ONLY to an address that passed, because the check runs inside the socket's own `lookup`, so a name
// that answers differently a moment later (DNS rebinding) cannot reach a private address; every redirect starts again from the top;
// the whole fetch (connect, redirects, body) shares one deadline and one size limit; a page that contains a secret (a token, a private
// key) is refused whole. Personal data (an e-mail address, a phone number) does NOT refuse the page: it is brought in and reported
// (kind and line, never the value) for a person to decide, the way `aik ingest scan` reports.
//
// This file has no dependencies beyond Node, so a workspace can run it alone. An HTML page is turned into Markdown by the converter in
// the engine when `aik` runs this (AIK_ENGINE_ROOT names the engine); without it the page text is stored as fetched.
import dns from 'node:dns';
import http from 'node:http';
import https from 'node:https';
import net from 'node:net';
import { createHash } from 'node:crypto';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { findSecrets } from '../lib/adapters.mjs';
import { personalDataKinds } from '../lib/personal-data.mjs';

export const MAX_PAGE_BYTES = 10 * 1024 * 1024;
export const FETCH_TIMEOUT_MS = 30000;
const MAX_REDIRECTS = 5;

function hasCredentials(url) {
  try {
    const u = new URL(url);
    return Boolean(u.username || u.password);
  } catch { return true; }
}

// ---- which addresses may be connected to ------------------------------------------------------------------------------

const V4_BLOCKED = [
  ['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12], ['192.0.0.0', 24],
  ['192.0.2.0', 24], ['192.88.99.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15], ['198.51.100.0', 24], ['203.0.113.0', 24],
  ['224.0.0.0', 4], ['240.0.0.0', 4], // multicast, reserved and the broadcast address
];
const v4Int = (a) => a.split('.').reduce((n, p) => (n * 256) + Number(p), 0);

function v4Public(addr) {
  const n = v4Int(addr);
  return !V4_BLOCKED.some(([base, bits]) => Math.floor(n / 2 ** (32 - bits)) === Math.floor(v4Int(base) / 2 ** (32 - bits)));
}

/** 16 bytes of an IPv6 address, or null. */
function parseV6(input) {
  let s = String(input).replace(/^\[|\]$/g, '');
  if (s.includes('%')) return null; // a zone id names a local interface
  const tail = /(\d+\.\d+\.\d+\.\d+)$/.exec(s);
  if (tail) {
    if (!net.isIPv4(tail[1])) return null;
    const b = tail[1].split('.').map(Number);
    s = s.slice(0, -tail[1].length) + ((b[0] << 8) | b[1]).toString(16) + ':' + ((b[2] << 8) | b[3]).toString(16);
  }
  const halves = s.split('::');
  if (halves.length > 2) return null;
  const head = halves[0] ? halves[0].split(':') : [];
  const rest = halves.length === 2 && halves[1] ? halves[1].split(':') : [];
  const fill = halves.length === 2 ? 8 - head.length - rest.length : 0;
  if (fill < (halves.length === 2 ? 1 : 0)) return null;
  const groups = [...head, ...Array(fill).fill('0'), ...rest];
  if (groups.length !== 8 || groups.some((g) => !/^[0-9a-f]{1,4}$/i.test(g))) return null;
  const out = new Uint8Array(16);
  groups.forEach((g, i) => { const v = parseInt(g, 16); out[i * 2] = v >> 8; out[i * 2 + 1] = v & 255; });
  return out;
}

function v6Public(addr) {
  const b = parseV6(addr);
  if (!b) return false;
  const v4 = (o) => v4Public(`${b[o]}.${b[o + 1]}.${b[o + 2]}.${b[o + 3]}`);
  if (b.every((x) => x === 0)) return false; // ::
  if (b.slice(0, 10).every((x) => x === 0) && b[10] === 255 && b[11] === 255) return v4(12); // ::ffff:a.b.c.d
  if (b.slice(0, 12).every((x) => x === 0)) return false; // ::1 and the old IPv4-compatible form
  if (b[0] === 0 && b[1] === 0x64 && b[2] === 0xff && b[3] === 0x9b) { // 64:ff9b::/96 maps an IPv4 address; 64:ff9b:1::/48 is local-use
    return b.slice(4, 12).every((x) => x === 0) ? v4(12) : false;
  }
  if ((b[0] & 0xe0) !== 0x20) return false; // only 2000::/3 is global unicast: this drops fc00::/7, fe80::/10, fec0::/10, ff00::/8, ::1, 100::/64
  if (b[0] === 0x20 && b[1] === 0x02) return v4(2); // 2002::/16 (6to4) carries an IPv4 address
  if (b[0] === 0x20 && b[1] === 0x01 && (b[2] < 0x02)) return false; // 2001:0::/23: Teredo, benchmarking, ORCHID, other special uses
  if (b[0] === 0x20 && b[1] === 0x01 && b[2] === 0x0d && b[3] === 0xb8) return false; // 2001:db8::/32 documentation
  if (b[0] === 0x3f && b[1] === 0xff && b[2] < 0x10) return false; // 3fff::/20 documentation
  return true;
}

/** Is this address (v4 or v6 text) one that a page on the public internet is served from? */
export function isPublicAddress(address) {
  const a = String(address).replace(/^\[|\]$/g, '');
  if (net.isIPv4(a)) return v4Public(a);
  if (net.isIPv6(a)) return v6Public(a);
  return false;
}

const isLoopbackAddress = (a) => /^127\./.test(a) || a === '::1' || /^::ffff:127\./i.test(a);
const isLoopbackName = (h) => h === 'localhost' || h.endsWith('.localhost') || h === '::1' || /^127\.\d+\.\d+\.\d+$/.test(h);
const bare = (hostname) => String(hostname).toLowerCase().replace(/^\[|\]$/g, '').replace(/\.$/, '');

/** A name that is local by its shape (localhost, .local, .internal, a single label): refused before anything is resolved. */
export function isPrivateName(hostname) {
  const h = bare(hostname);
  if (net.isIP(h)) return !isPublicAddress(h);
  return isLoopbackName(h) || h.endsWith('.local') || h.endsWith('.internal') || h.endsWith('.localdomain') || !h.includes('.');
}

const REFUSED_ADDRESS = 'addresses on this machine or a private network are refused';

export const defaultResolve = (hostname) => dns.promises.lookup(hostname, { all: true, verbatim: true });

/**
 * Resolve `hostname` and return its addresses, or throw: every address must be public (one private answer refuses the name, so a mixed
 * answer cannot be used to slip one through). `allowLoopbackHttp` (tests only) also accepts a name that resolves only to this machine.
 */
export async function resolvePublic(hostname, { resolve = defaultResolve, allowLoopbackHttp = false } = {}) {
  const h = bare(hostname);
  if (net.isIP(h)) {
    if (!isPublicAddress(h) && !(allowLoopbackHttp && isLoopbackAddress(h))) throw new Error(`${h}: ${REFUSED_ADDRESS}`);
    return [{ address: h, family: net.isIPv6(h) ? 6 : 4 }];
  }
  if (!allowLoopbackHttp && isPrivateName(h)) throw new Error(`${h}: ${REFUSED_ADDRESS}`);
  let list;
  try { list = await resolve(h); } catch (e) { throw new Error(`could not find ${h} (${String(e.code ?? e.message).split('\n')[0]})`); }
  if (!Array.isArray(list)) list = [list];
  if (!list.length) throw new Error(`could not find ${h}`);
  for (const { address } of list) {
    if (!isPublicAddress(address) && !(allowLoopbackHttp && isLoopbackName(h) && isLoopbackAddress(address))) throw new Error(`${h} resolves to ${address}: ${REFUSED_ADDRESS}`);
  }
  return list.map(({ address, family }) => ({ address, family: family ?? (net.isIPv6(address) ? 6 : 4) }));
}

/**
 * A `lookup` function for node:http(s) and node:net: it resolves, validates, and hands the connection ONLY an address that passed.
 * Because the socket asks it at connect time, there is no gap between "checked" and "connected to".
 */
export function guardedLookup({ resolve = defaultResolve, allowLoopbackHttp = false } = {}) {
  return (hostname, options, callback) => {
    if (typeof options === 'function') { callback = options; options = {}; }
    resolvePublic(hostname, { resolve, allowLoopbackHttp }).then((list) => {
      const want = options?.family === 4 || options?.family === 6 ? list.filter((a) => a.family === options.family) : list;
      if (!want.length) throw new Error(`${hostname} has no address of the requested kind`);
      if (options?.all) callback(null, want);
      else callback(null, want[0].address, want[0].family);
    }, (err) => callback(err));
  };
}

/**
 * Throws an Error whose message says why `url` may not be fetched (scheme, credentials, local names and address literals). The names that
 * need resolving are checked at connect time by `guardedLookup`. `allowLoopbackHttp` is for tests only: it lets a plain-http address of
 * this machine through; nothing on the command line sets it.
 */
export function assertFetchable(url, { allowLoopbackHttp = false } = {}) {
  let u;
  try { u = new URL(url); } catch { throw new Error(`"${url}" is not a web address`); }
  const testOnly = allowLoopbackHttp && u.protocol === 'http:' && isLoopbackName(bare(u.hostname));
  if (u.protocol !== 'https:' && !testOnly) throw new Error('url ingest accepts only https:// addresses');
  if (hasCredentials(url)) throw new Error('credentialed URLs are refused: export the page and use aik ingest folder');
  if (!testOnly && isPrivateName(u.hostname)) throw new Error(REFUSED_ADDRESS);
  return u;
}

// ---- scanning ----------------------------------------------------------------------------------------------------------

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

const PERSONAL_LABEL = { 'email address': 'an e-mail address', 'phone number': 'a phone number' };

/** The one sentence that reports personal data in a page, or null. An unknown kind is named as the scanner names it. */
export function describePersonalData(personal, where = 'the fetched page') {
  if (!personal.length) return null;
  const parts = personal.map((p) => `${p.lines.length} line${p.lines.length === 1 ? '' : 's'} with ${PERSONAL_LABEL[p.kind] ?? `personal data (${p.kind})`}`);
  const at = personal.flatMap((p) => p.lines).sort((a, b) => a - b).slice(0, 5).join(', ');
  return `personal data found in ${where}: ${parts.join(', ')} (page text lines ${at}; values not shown). It was brought in. A person decides whether it may stay: look at the normalized file, and remove it by fixing the source and ingesting again. See \`aik ingest scan\``;
}

// ---- fetching ----------------------------------------------------------------------------------------------------------

/** The default transport: node:http(s) with the guarded lookup, a fresh connection (no agent pool), no automatic redirects. */
export function nodeTransport({ url, lookup, signal, headers }) {
  return new Promise((resolve, reject) => {
    const u = new URL(url);
    const mod = u.protocol === 'https:' ? https : http;
    const req = mod.request(u, { method: 'GET', headers, lookup, signal, agent: false }, (res) => {
      resolve({ status: res.statusCode, headers: { get: (n) => { const v = res.headers[String(n).toLowerCase()]; return (Array.isArray(v) ? v[0] : v) ?? null; } }, body: res });
    });
    req.on('error', reject);
    req.end();
  });
}

async function readCapped(body, max) {
  const chunks = [];
  let size = 0;
  for await (const chunk of body) {
    size += chunk.length;
    if (size > max) { body.destroy?.(); throw new Error(`the page is larger than ${max / 1048576} MB`); }
    chunks.push(Buffer.from(chunk));
  }
  return Buffer.concat(chunks);
}

/** Test hooks (code only; no command line, environment variable or config key reaches them): a stand-in transport and resolver for every fetch in this process. */
export const testHooks = { transport: null, resolve: null };

/**
 * GET a page, following up to 5 redirects; every hop is checked from the top. One deadline covers the whole fetch.
 * @param {object} opts  transport / resolve are for tests; allowLoopbackHttp is for tests only and is never set by the command line
 * @returns {Promise<{ buffer: Buffer, contentType: string, finalUrl: string, etag?: string, lastModified?: string }>}
 */
export async function fetchPage(url, { transport = testHooks.transport ?? nodeTransport, resolve = testHooks.resolve ?? defaultResolve, allowLoopbackHttp = false, timeoutMs = FETCH_TIMEOUT_MS, maxBytes = MAX_PAGE_BYTES } = {}) {
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), timeoutMs);
  const lookup = guardedLookup({ resolve, allowLoopbackHttp });
  let current = url;
  try {
    for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
      assertFetchable(current, { allowLoopbackHttp });
      const res = await transport({ url: current, lookup, signal: ac.signal, headers: { accept: 'text/html,text/plain,text/markdown,application/pdf;q=0.8', 'user-agent': 'aik (knowledge-base ingest)' } });
      const status = Number(res.status ?? 0);
      if (status >= 300 && status < 400 && res.headers?.get?.('location')) {
        res.body?.destroy?.();
        current = new URL(res.headers.get('location'), current).href;
        continue;
      }
      if (status < 200 || status >= 300) { res.body?.destroy?.(); throw new Error(`fetch failed: HTTP ${status || '?'}`); }
      const declared = Number(res.headers.get('content-length'));
      if (Number.isFinite(declared) && declared > maxBytes) { res.body?.destroy?.(); throw new Error(`the page is larger than ${maxBytes / 1048576} MB`); }
      const buffer = await readCapped(res.body, maxBytes);
      return {
        buffer,
        contentType: String(res.headers.get('content-type') ?? '').toLowerCase(),
        finalUrl: current,
        etag: res.headers.get('etag') ?? undefined,
        lastModified: res.headers.get('last-modified') ?? undefined,
      };
    }
    throw new Error(`more than ${MAX_REDIRECTS} redirects`);
  } catch (e) {
    if (ac.signal.aborted) throw new Error(`the address did not finish answering within ${Math.round(timeoutMs / 1000)} seconds; nothing was kept`);
    throw e;
  } finally {
    clearTimeout(timer);
  }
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

export async function ingest({ input: url, guard, transport, resolve }) {
  const page = await fetchPage(url, { ...(transport ? { transport } : {}), ...(resolve ? { resolve } : {}) });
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
