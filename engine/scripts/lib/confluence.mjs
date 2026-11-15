// Publish pages to Confluence as one-way copies.
//
// Targets the Confluence Cloud REST API (v1 "content" endpoints under <base_url>/rest/api/content),
// authenticated with an Atlassian account email + API token via HTTP Basic. It has only been run
// against a stand-in server, never a real Confluence. Data Center/Server (personal access tokens)
// is not supported.
//
// The credentials come from the environment (CONFLUENCE_EMAIL, CONFLUENCE_API_TOKEN) and are
// never written to config, state, logs or error messages.
//
// Only pages this publisher created are ever updated. Their ids are recorded in
// publish/confluence-state.json (committed, no secrets). Pages that exist in Confluence for any
// other reason are never touched; a title clash is reported, not resolved by adopting the page.
import fs from 'node:fs';
import { safeJoin, writeFileEnsured, sha256 } from './fs-safe.mjs';
import { parseMarkdown, renderStorage, escapeHtml } from './render.mjs';
import { makeLinker } from './publish.mjs';

export const STATE_FILE = 'publish/confluence-state.json';
const EVIDENCE_LABEL = { verified: 'Verified', 'documented-only': 'Documented only', inferred: 'Inferred' };
const TIMEOUT_MS = 30000;

export function loadState(ws) {
  const file = safeJoin(ws, STATE_FILE);
  if (!fs.existsSync(file)) return { version: 1, base_url: null, space: null, pages: {} };
  const s = JSON.parse(fs.readFileSync(file, 'utf8'));
  if (!s || typeof s !== 'object' || typeof s.pages !== 'object' || s.pages === null) throw new Error(`${STATE_FILE} is malformed`);
  return s;
}

function saveState(ws, state) {
  writeFileEnsured(safeJoin(ws, STATE_FILE), `${JSON.stringify(state, null, 2)}\n`);
}

/** https only (plain http is allowed for a server on this machine, which is how the tests run). */
export function checkBaseUrl(raw) {
  let u;
  try { u = new URL(raw); } catch { throw new Error(`confluence base_url "${raw}" is not a valid address`); }
  const loopback = ['127.0.0.1', 'localhost', '[::1]'].includes(u.hostname);
  if (u.protocol !== 'https:' && !(u.protocol === 'http:' && loopback)) throw new Error('confluence base_url must start with https://');
  if (u.username || u.password) throw new Error('confluence base_url must not contain a user name or password; credentials come from the environment');
  if (u.search || u.hash) throw new Error('confluence base_url must not have a query or fragment');
  return u.toString().replace(/\/+$/, '');
}

const evidenceNote = (data) => {
  if (!data?.evidence && !data?.verified_at) return '';
  const parts = [];
  if (data.evidence) parts.push(`Evidence: <strong>${escapeHtml(EVIDENCE_LABEL[data.evidence] ?? data.evidence)}</strong>`);
  const v = data.verified_at;
  if (v?.date) parts.push(`checked ${escapeHtml(String(v.date))}${v.commit ? ` at commit ${escapeHtml(String(v.commit))}` : ''}`);
  return `<p>${parts.join(' &middot; ')}</p>`;
};

/** Work out titles (unique within this set) and the storage body for every page. */
export function planPages(ws, pages, { titlePrefix = '', team, workspaceName }) {
  const seen = new Map();
  const titles = new Map();
  for (const p of pages) {
    let t = `${titlePrefix}${p.rel === 'kb/index.md' ? `${team} knowledge base` : p.title}`.slice(0, 250);
    if (seen.has(t)) t = `${t} (${p.rel.replace(/\.md$/, '')})`;
    seen.set(t, p.rel);
    titles.set(p.rel, t);
  }
  const byRel = new Map(pages.map((p) => [p.rel, p]));
  const unresolved = [];
  const planned = pages.map((p) => {
    const link = makeLinker(byRel, p.rel, { unresolved, onTarget: (page) => ({ page: titles.get(page.rel) }) });
    const stamp = `<ac:structured-macro ac:name="info"><ac:rich-text-body><p><strong>Generated from the ${escapeHtml(workspaceName)} workspace (<code>${escapeHtml(p.rel)}</code>). Do not edit this page here:</strong> edits are overwritten the next time it is published. Change the workspace instead.</p></ac:rich-text-body></ac:structured-macro>`;
    const body = stamp + evidenceNote(p.data) + renderStorage(parseMarkdown(p.body), { link });
    return { rel: p.rel, title: titles.get(p.rel), body, hash: sha256(`${titles.get(p.rel)}\n${body}`) };
  });
  return { planned, unresolved };
}

/** What a publish would do, from the state file alone (no network). */
export function diffPlan(planned, state) {
  const rows = planned.map((p) => {
    const have = state.pages[p.rel];
    if (!have) return { ...p, action: 'create' };
    return { ...p, action: have.hash === p.hash ? 'unchanged' : 'update', id: have.id };
  });
  const inSet = new Set(planned.map((p) => p.rel));
  const retired = Object.entries(state.pages).filter(([rel]) => !inSet.has(rel)).map(([rel, v]) => ({ rel, title: v.title, id: v.id }));
  return { rows, retired };
}

export class ConfluenceError extends Error {
  constructor(message, { status, fatal = false } = {}) {
    super(message);
    this.status = status;
    this.fatal = fatal;
  }
}

function makeClient(base, { email, token, fetchImpl = fetch }) {
  const auth = `Basic ${Buffer.from(`${email}:${token}`).toString('base64')}`;
  const scrub = (text) => String(text).split(token).join('***').split(auth).join('***').split(Buffer.from(`${email}:${token}`).toString('base64')).join('***');
  return async function request(method, pathAndQuery, body) {
    let res;
    try {
      res = await fetchImpl(`${base}${pathAndQuery}`, {
        method,
        redirect: 'manual',
        signal: AbortSignal.timeout(TIMEOUT_MS),
        headers: { Authorization: auth, Accept: 'application/json', ...(body ? { 'Content-Type': 'application/json' } : {}) },
        body: body ? JSON.stringify(body) : undefined,
      });
    } catch (e) {
      throw new ConfluenceError(scrub(`Could not reach Confluence: ${e.cause?.code ?? e.name ?? 'network error'}`), { fatal: true });
    }
    if (res.status >= 300 && res.status < 400) throw new ConfluenceError('Confluence answered with a redirect; check base_url (it should end in /wiki for Confluence Cloud)', { status: res.status, fatal: true });
    const text = await res.text();
    if (res.status === 401 || res.status === 403) throw new ConfluenceError(`Confluence refused the credentials or the permission (HTTP ${res.status}). Check CONFLUENCE_EMAIL, CONFLUENCE_API_TOKEN and that the account can add pages to the space.`, { status: res.status, fatal: true });
    if (res.status === 429) throw new ConfluenceError('Confluence is rate limiting this account (HTTP 429). Nothing more was sent; try again later.', { status: 429, fatal: true });
    if (!res.ok) {
      let detail = '';
      try { detail = JSON.parse(text).message ?? ''; } catch { /* not JSON */ }
      throw new ConfluenceError(scrub(`HTTP ${res.status}${detail ? `: ${String(detail).slice(0, 200)}` : ''}`), { status: res.status });
    }
    try { return JSON.parse(text); } catch { throw new ConfluenceError('Confluence sent a response that is not JSON', { status: res.status, fatal: true }); }
  };
}

/**
 * Send the plan. Stops at the first fatal problem (credentials, rate limit, network); a problem
 * with a single page is recorded and the run goes on. State is saved after every page so a
 * partial run is never lost.
 */
export async function applyPlan(ws, { rows, retired }, { base, space, parent, email, token, overwrite = false, state, fetchImpl, log = () => {} }) {
  const request = makeClient(base, { email, token, fetchImpl });
  const result = { created: [], updated: [], unchanged: [], skipped: [], failed: [], retired, stopped: null };
  state.base_url = base;
  state.space = space;
  let rootId = null;
  const index = rows.find((r) => r.rel === 'kb/index.md');
  if (index && state.pages[index.rel]) rootId = state.pages[index.rel].id;

  for (const row of rows) {
    const have = state.pages[row.rel];
    try {
      if (row.action === 'unchanged') { result.unchanged.push(row.rel); continue; }
      if (row.action === 'create') {
        const parentId = row.rel === 'kb/index.md' ? parent : (rootId ?? parent);
        if (row.rel !== 'kb/index.md' && index && !rootId) { result.skipped.push({ rel: row.rel, why: 'its parent (the index page) could not be created' }); continue; }
        const made = await request('POST', '/rest/api/content', {
          type: 'page',
          title: row.title,
          space: { key: space },
          ...(parentId ? { ancestors: [{ id: String(parentId) }] } : {}),
          body: { storage: { value: row.body, representation: 'storage' } },
        });
        if (!made?.id) throw new ConfluenceError('Confluence did not return a page id');
        state.pages[row.rel] = { id: String(made.id), title: row.title, hash: row.hash, version: made.version?.number ?? 1 };
        if (row.rel === 'kb/index.md') rootId = String(made.id);
        result.created.push(row.rel);
        saveState(ws, state);
        log(`created  ${row.rel}`);
        continue;
      }
      // update
      let remote;
      try { remote = await request('GET', `/rest/api/content/${encodeURIComponent(have.id)}?expand=version`); } catch (e) {
        if (e.status === 404) { result.skipped.push({ rel: row.rel, why: `page ${have.id} no longer exists in Confluence; remove its entry from ${STATE_FILE} to create it again` }); continue; }
        throw e;
      }
      const remoteVersion = remote.version?.number ?? have.version;
      if (remoteVersion > have.version && !overwrite) {
        result.skipped.push({ rel: row.rel, why: `edited in Confluence since the last publish (version ${remoteVersion}, last written ${have.version}); use --overwrite to replace the edit` });
        continue;
      }
      const updated = await request('PUT', `/rest/api/content/${encodeURIComponent(have.id)}`, {
        id: have.id,
        type: 'page',
        title: row.title,
        version: { number: remoteVersion + 1 },
        body: { storage: { value: row.body, representation: 'storage' } },
      });
      state.pages[row.rel] = { id: have.id, title: row.title, hash: row.hash, version: updated.version?.number ?? remoteVersion + 1 };
      result.updated.push(row.rel);
      saveState(ws, state);
      log(`updated  ${row.rel}`);
    } catch (e) {
      if (!(e instanceof ConfluenceError)) throw e;
      if (e.fatal) { result.stopped = e.message; break; }
      const clash = e.status === 400 && /title/i.test(e.message) ? ' A page with this title may already exist in the space; set title_prefix in the publish settings.' : '';
      result.failed.push({ rel: row.rel, why: `${e.message}${clash}` });
    }
  }
  return result;
}
