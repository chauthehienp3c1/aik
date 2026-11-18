// `aik ingest <item...>`: folders, files, web pages and repositories in any mix, one command.
//
// Each item is classified, converted to Markdown where it needs to be (src/convert/), staged under the workspace's
// sources/exports/added/ (raw exports are git-ignored, as for every other export), and then brought in by the WORKSPACE'S OWN
// pinned `ingestFolder` / `ingestRepos`, so trust tiers, secret refusal, ids, idempotence and the manifest follow that workspace's
// engine version, and `ingest folder` / `ingest repo` stay exactly as they were. One line per item; a failure never stops the others.
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { convertBytes, stagedName, MAX_FILE_BYTES } from './convert/index.mjs';
import { convertUrl, urlStem } from './convert/web.mjs';
import { DepsMissing, plural } from './convert/util.mjs';
import { walk } from '../engine/scripts/lib/fs-safe.mjs';

const MAX_FOLDER_FILES = 5000;
export const STAGE_DIR = path.join('sources', 'exports', 'added');
const GIT_HOSTS = new Set(['github.com', 'gitlab.com', 'bitbucket.org']);

// ---- classification ----------------------------------------------------------------------------------------------

/** Is this https URL the address of a code repository (rather than a web page)? `github.com/org/name`, or anything ending `.git`. */
export function isRepoWebUrl(u) {
  const segs = u.pathname.split('/').filter(Boolean);
  if (u.pathname.endsWith('.git')) return segs.length >= 1;
  return GIT_HOSTS.has(u.hostname.toLowerCase()) && segs.length === 2;
}

/**
 * @returns {{ kind: 'repo-url'|'repo-path'|'web'|'folder'|'file'|'refused'|'missing', item: string, why?: string }}
 * Nothing here reads a file or the network.
 */
export function classify(item, { cwd = process.cwd(), allowLoopbackHttp = false } = {}) {
  const s = String(item);
  if (/^ssh:\/\/|^file:\/\/\//i.test(s) || /^[A-Za-z0-9._-]+@[A-Za-z0-9.-]+:[^\s]+$/.test(s) && !fs.existsSync(path.resolve(cwd, s))) return { kind: 'repo-url', item: s };
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(s)) {
    let u;
    try { u = new URL(s); } catch { return { kind: 'refused', item: s, why: 'not a valid web address' }; }
    const loopback = ['localhost', '127.0.0.1', '[::1]'].includes(u.hostname.toLowerCase());
    if (u.protocol === 'http:' && allowLoopbackHttp && loopback && !u.username && !u.password) return { kind: 'web', item: s }; // test hook only: the command line never sets it
    if (u.protocol === 'http:') return { kind: 'refused', item: s, why: 'only https:// addresses are accepted (the address was not fetched)' };
    if (u.protocol !== 'https:') return { kind: 'refused', item: s, why: `${u.protocol} addresses are not supported` };
    if (u.username || u.password) return { kind: 'refused', item: s.replace(/^(https:\/\/)[^/@\s]+@/i, '$1'), why: 'the address carries a user name or password; aik never stores or sends one. Export the page and add the file instead' };
    return { kind: isRepoWebUrl(u) ? 'repo-url' : 'web', item: s };
  }
  const abs = path.resolve(cwd, s);
  let st;
  try { st = fs.statSync(abs); } catch { return { kind: 'missing', item: s, why: `${abs} does not exist` }; }
  if (st.isDirectory()) return { kind: fs.existsSync(path.join(abs, '.git')) ? 'repo-path' : 'folder', item: s, abs };
  if (st.isFile()) return { kind: 'file', item: s, abs, size: st.size };
  return { kind: 'refused', item: s, why: 'not a file or folder' };
}

// ---- the workspace's own scripts -------------------------------------------------------------------------------------

async function workspaceApi(ws) {
  const scripts = fs.realpathSync(path.join(ws, 'scripts'));
  const imp = (rel) => import(pathToFileURL(path.join(scripts, rel)).href);
  const missing = (what) => new Error(`this workspace is on an older engine (its scripts lack ${what}). Run \`aik update\`, then try again. Nothing was changed.`);
  try {
    const [ingestMod, folderMod, repoMod, wsMod, lockMod, indexMod] = await Promise.all([
      imp('ingest.mjs'), imp('lib/folder-ingest.mjs'), imp('lib/repo-ingest.mjs'), imp('lib/workspace.mjs'), imp('lib/workspace-lock.mjs'), imp('lib/corpus-index.mjs'),
    ]);
    for (const [fn, name] of [[ingestMod.ingestSource, 'ingestSource'], [folderMod.ingestFolder, 'ingestFolder'], [repoMod.ingestRepos, 'ingestRepos'], [wsMod.loadManifest, 'loadManifest'], [lockMod.lockWorkspace, 'lockWorkspace']]) {
      if (typeof fn !== 'function') throw missing(name);
    }
    return { ingestSource: ingestMod.ingestSource, ingestFolder: folderMod.ingestFolder, ingestRepos: repoMod.ingestRepos, loadManifest: wsMod.loadManifest, lockWorkspace: lockMod.lockWorkspace, maybeUpdateCorpusIndex: indexMod.maybeUpdateCorpusIndex };
  } catch (e) {
    if (e.code === 'ERR_MODULE_NOT_FOUND') throw missing(path.basename(String(e.message).match(/'([^']+)'/)?.[1] ?? 'a script'));
    throw e;
  }
}

// ---- staging ---------------------------------------------------------------------------------------------------------

const h6 = (s) => createHash('sha256').update(s).digest('hex').slice(0, 6);
const slugOf = (base) => base.toLowerCase().replace(/\.[a-z0-9]{1,5}$/, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 56) || 'doc';
const safeSegment = (s) => (s.normalize('NFC').replace(/[^\p{L}\p{N}._ -]/gu, '_').replace(/^\.+/, '').slice(0, 120).trim() || 'file');
const safeRel = (rel) => rel.split('/').filter(Boolean).map(safeSegment).join('/');

function readRegistry(file) {
  try { const v = JSON.parse(fs.readFileSync(file, 'utf8')); return v && typeof v === 'object' && !Array.isArray(v) ? v : {}; } catch { return {}; }
}

/** Write only when the bytes differ, so a re-run leaves the files (and their modified dates) alone. */
function writeIfChanged(file, content) {
  const data = Buffer.isBuffer(content) ? content : Buffer.from(content, 'utf8');
  try { if (fs.readFileSync(file).equals(data)) return false; } catch { /* new file */ }
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, data);
  return true;
}

// ---- one item -------------------------------------------------------------------------------------------------------

/** A leaf's identity is the file it came from (and its path inside an archive), so one file given twice is one source. */
function withKeys(leaves, name, abs) {
  return leaves.map((l) => ({ ...l, key: `${abs}${l.name.slice(name.length)}` }));
}

/** The leaves of one file or folder, read from disk. A folder is walked; hidden entries and node_modules are not entered, and the count says so. */
async function readLeaves(c) {
  if (c.kind === 'file') {
    if (c.size > MAX_FILE_BYTES) return { leaves: [{ name: path.basename(c.abs), format: 'file', status: 'not-read', why: `larger than ${MAX_FILE_BYTES / 1048576} MB; split it, or add the part that matters`, meta: {}, gaps: [], notes: [] }], hidden: 0 };
    return { leaves: withKeys(await convertBytes({ name: path.basename(c.abs), buffer: fs.readFileSync(c.abs) }), path.basename(c.abs), c.abs), hidden: 0 };
  }
  const all = walk(c.abs, { skipDirs: ['node_modules'] });
  const files = all.filter((rel) => !rel.split('/').some((seg) => seg.startsWith('.')));
  const hidden = all.length - files.length;
  if (files.length > MAX_FOLDER_FILES) throw new Error(`${files.length} files is more than the ${MAX_FOLDER_FILES} this command takes in one go. Split the folder, or add the important parts one by one.`);
  const leaves = [];
  for (const rel of files) {
    const abs = path.join(c.abs, rel);
    const size = fs.statSync(abs).size;
    if (size > MAX_FILE_BYTES) { leaves.push({ name: rel, format: 'file', status: 'not-read', why: `larger than ${MAX_FILE_BYTES / 1048576} MB; split it, or add the part that matters`, meta: {}, gaps: [], notes: [] }); continue; }
    leaves.push(...withKeys(await convertBytes({ name: rel, buffer: fs.readFileSync(abs) }), rel, abs));
  }
  return { leaves, hidden };
}

const TRUST_NOTE = /^cannot tell whether a person wrote it/;
const DATE_NOTE = /^date unknown/;

/**
 * Stage `leaves` under the workspace and bring them in with the workspace's ingestFolder.
 * Returns one entry per leaf: { display, status: 'added'|'updated'|'unchanged'|'not-read'|'failed', id?, gaps, notes, why? }.
 */
async function bringIn({ ws, api, itemKey, stem, leaves, registry, manifestIds, opts }) {
  const itemDir = path.join(ws, STAGE_DIR, `${slugOf(stem)}-${h6(itemKey)}`);
  const out = new Array(leaves.length).fill(null);
  const staged = new Map(); // staged rel path -> { leaf, index }
  leaves.forEach((leaf, index) => {
    if (leaf.status === 'note') { out[index] = { display: leaf.name, status: 'note', gaps: [], notes: leaf.notes ?? [] }; return; }
    if (leaf.status === 'not-read') { out[index] = { display: leaf.name, status: leaf.failed ? 'failed' : 'not-read', gaps: leaf.gaps ?? [], notes: leaf.notes ?? [], why: leaf.why }; return; }
    let rel = safeRel(stagedName(leaf.name, leaf.status));
    const dir = path.posix.dirname(rel);
    let base = path.posix.basename(rel);
    const key = leaf.key ?? `${itemKey}::${leaf.name}`;
    let slug = slugOf(base);
    const taken = (x) => (registry[x] && registry[x] !== key) || (!registry[x] && manifestIds.has(x));
    if (taken(slug)) {
      const ext = path.posix.extname(base);
      base = `${base.slice(0, base.length - ext.length)}-${h6(key)}${ext}`;
      slug = slugOf(base);
    }
    registry[slug] = key;
    rel = dir === '.' ? base : `${dir}/${base}`;
    writeIfChanged(path.join(itemDir, rel), leaf.status === 'passthrough' ? leaf.bytes : leaf.markdown);
    staged.set(rel, { leaf, index });
  });
  if (staged.size) {
    const { rows } = await api.ingestFolder(ws, itemDir, { ingestSource: api.ingestSource, trust: opts.trust, date: opts.date, note: opts.note, maxFiles: MAX_FOLDER_FILES + 100 });
    const byFile = new Map(rows.map((r) => [r.file, r]));
    for (const [rel, { leaf, index }] of staged) {
      const r = byFile.get(rel);
      const rowNotes = r?.notes ?? [];
      const notes = [...(leaf.notes ?? []), ...rowNotes.filter((n) => !TRUST_NOTE.test(n) && !DATE_NOTE.test(n))];
      if (!r) out[index] = { display: leaf.name, status: 'failed', gaps: leaf.gaps ?? [], notes, why: 'it was not picked up after conversion' };
      else if (r.result === 'skipped') out[index] = { display: leaf.name, status: 'failed', gaps: leaf.gaps ?? [], notes, why: r.why };
      else out[index] = { display: leaf.name, status: r.result, id: r.id, gaps: leaf.gaps ?? [], notes, format: leaf.format, sawTrust: rowNotes.some((n) => TRUST_NOTE.test(n)) };
    }
  }
  return out;
}

// ---- the whole command -----------------------------------------------------------------------------------------------

/**
 * @param {object} p
 * @param {string} p.ws                 the workspace folder
 * @param {string[]} p.items
 * @param {object} [p.fetchOptions]     test hooks of the url adapter (fetchImpl, allowLoopbackHttp); the command line passes none
 * @returns {Promise<{ results: object[], counts: object, failed: number }>}
 */
export async function ingestMixed({ ws, items, trust, date, note, cwd = process.cwd(), noIndex = false, fetchOptions = {}, env = process.env, say = console.log, warn = console.error }) {
  const api = await workspaceApi(ws);
  const release = api.lockWorkspace(ws, 'ingest');
  try {
    const registryFile = path.join(ws, STAGE_DIR, '.origins.json');
    const registry = readRegistry(registryFile);
    const manifestIds = new Set(api.loadManifest(ws).sources.map((s) => s.id));
    const opts = { trust, date, note };
    const results = [];
    let sawTrust = false;
    for (const item of items) {
      const c = classify(item, { cwd, allowLoopbackHttp: Boolean(fetchOptions.allowLoopbackHttp) });
      const r = { item, kind: c.kind, entries: [], hidden: 0 };
      results.push(r);
      try {
        if (c.kind === 'refused' || c.kind === 'missing') {
          r.entries.push({ display: c.item, status: 'failed', gaps: [], notes: [], why: c.why });
        } else if (c.kind === 'repo-url' || c.kind === 'repo-path') {
          const { rows } = await api.ingestRepos(ws, [item], { ingestSource: api.ingestSource, options: { note } }); // trust is not passed: a repository stays "code"
          for (const row of rows) {
            if (row.status === 'failed') r.entries.push({ display: row.input, status: 'failed', gaps: [], notes: [], why: row.message });
            else r.entries.push({ display: row.input, status: { ingested: 'added', refreshed: 'updated', unchanged: 'unchanged' }[row.status], id: row.id, gaps: [], notes: row.notes ?? [], format: 'repo', detail: `code repository at ${row.commit}${row.clone ? ` (${row.cloned ? 'cloned' : 'clone kept'} at ${row.clone})` : ''}` });
          }
        } else if (c.kind === 'web') {
          const leaf = await convertUrl(c.item, fetchOptions);
          const leaves = leaf.status === 'converted' ? [{ ...leaf, name: `${urlStem(c.item)}.md` }] : [{ ...leaf, name: c.item }];
          r.entries.push(...await bringIn({ ws, api, itemKey: c.item, stem: urlStem(c.item), leaves, registry, manifestIds, opts }));
          for (const e of r.entries) if (e.status === 'added' || e.status === 'updated' || e.status === 'unchanged') e.display = c.item;
          if (leaf.personal?.length) r.personal = leaf.personal;
        } else {
          const { leaves, hidden } = await readLeaves(c);
          r.hidden = hidden;
          r.entries.push(...await bringIn({ ws, api, itemKey: c.abs, stem: path.basename(c.abs), leaves, registry, manifestIds, opts }));
        }
      } catch (e) {
        if (e instanceof DepsMissing) throw e;
        r.entries.push({ display: item, status: 'failed', gaps: [], notes: [], why: String(e.message ?? e).split('\n')[0] });
      }
      // a file the person named on its own that gave nothing is a failure, not a quiet "not read"
      if ((c.kind === 'file' || c.kind === 'web') && r.entries.length === 1 && r.entries[0].status === 'not-read') r.entries[0].status = 'failed';
      for (const e of r.entries) if (e.sawTrust) sawTrust = true;
      fs.mkdirSync(path.dirname(registryFile), { recursive: true });
      fs.writeFileSync(registryFile, `${JSON.stringify(Object.fromEntries(Object.entries(registry).sort()), null, 2)}\n`);
      say(renderItem(r));
    }
    const counts = tally(results);
    const pdfSeen = results.some((x) => x.entries.some((e) => (e.format === 'pdf' || e.format === 'web-pdf') && ['added', 'updated', 'unchanged'].includes(e.status)));
    say(renderSummary(counts, sawTrust, trust, pdfSeen));
    if (counts.added + counts.updated) await api.maybeUpdateCorpusIndex(ws, { noIndex, notice: (m) => warn(m) });
    return { results, counts, failed: counts.failed };
  } finally {
    release();
  }
}

// ---- the report ------------------------------------------------------------------------------------------------------

export function tally(results) {
  const c = { added: 0, updated: 0, unchanged: 0, withGaps: 0, notRead: 0, failed: 0 };
  for (const r of results) {
    for (const e of r.entries) {
      if (e.status === 'note') continue;
      if (e.status === 'added') c.added++; else if (e.status === 'updated') c.updated++; else if (e.status === 'unchanged') c.unchanged++;
      else if (e.status === 'not-read') c.notRead++; else c.failed++;
      if (['added', 'updated', 'unchanged'].includes(e.status) && e.gaps.length) c.withGaps++;
    }
  }
  return c;
}

const WORD = { added: 'added', updated: 'updated', unchanged: 'unchanged', 'not-read': 'not read', failed: 'FAILED' };
const line = (e, indent = '  ') => `${indent}${WORD[e.status].padEnd(10)} ${e.display}${e.id ? `  ->  ${e.id}` : ''}${e.detail ? `  (${e.detail})` : ''}`;

export function renderItem(r) {
  const out = [];
  const real = r.entries.filter((e) => e.status !== 'note');
  const detail = (e, pad = '             ') => {
    if (e.status === 'failed' || e.status === 'not-read') out.push(`${pad}${e.why}`);
    for (const g of e.gaps) out.push(`${pad}- not carried over: ${g}`);
    for (const n of e.notes) out.push(`${pad}- ${n}`);
  };
  if (real.length === 1 && r.kind !== 'folder') {
    out.push(line(real[0]));
    detail(real[0]);
  } else {
    const c = tally([{ entries: real }]);
    const parts = [c.added && `${c.added} added`, c.updated && `${c.updated} updated`, c.unchanged && `${c.unchanged} unchanged`, c.notRead && `${c.notRead} not read`, c.failed && `${c.failed} failed`].filter(Boolean);
    out.push(`  ${(r.kind === 'folder' ? 'folder' : 'archive').padEnd(10)} ${r.item}  (${plural(real.length, 'file')}${parts.length ? `: ${parts.join(', ')}` : ''})`);
    for (const e of real) {
      const attention = e.status === 'failed' || e.status === 'not-read' || e.gaps.length || e.notes.length;
      if (!attention) continue;
      out.push(line(e, '    '));
      detail(e, '               ');
    }
    if (!real.length) out.push(`             nothing in it could be added`);
  }
  for (const e of r.entries.filter((x) => x.status === 'note')) for (const n of e.notes) out.push(`             - ${n}`);
  if (r.hidden) out.push(`             - ${plural(r.hidden, 'hidden or dependency file')} not entered (names starting with a dot, and node_modules)`);
  return out.join('\n');
}

export function renderSummary(c, sawTrust, trust, pdfSeen = false) {
  const parts = [`${c.added} added`, `${c.updated} updated`, `${c.unchanged} unchanged`];
  const tail = [c.withGaps && `${c.withGaps} with gaps (what is missing is listed above)`, c.notRead && `${c.notRead} not read (what to do is listed above)`, c.failed && `${c.failed} failed`].filter(Boolean);
  const lines = ['', `${parts.join(', ')}${tail.length ? `; ${tail.join('; ')}` : ''}.`];
  if (pdfSeen) lines.push('PDF text is read line by line: columns and tables in a PDF may need a look.');
  if (sawTrust && !trust) lines.push('Trust is the lowest tier (ai-or-undated) because aik cannot tell who wrote a file. If people wrote them, run again with --trust human-docs.');
  if (c.added + c.updated) lines.push('The new sources are "unverified". Next, in Cursor chat (not the terminal): /aik to ask questions about them.');
  return lines.join('\n');
}
