// `aik ingest <item...>`: folders, files, web pages and repositories in any mix, one command.
//
// Each item is classified, converted to Markdown where it needs to be (src/convert/), staged under the workspace's .aik/added/ (kept
// out of git, and out of the folder `aik ingest folder` reads by default), and then brought in by the WORKSPACE'S OWN pinned
// `ingestFolder` / `ingestRepos`, so trust tiers, secret refusal, ids, idempotence and the manifest follow that workspace's engine
// version, and `ingest folder` / `ingest repo` stay exactly as they were. One line per item; a failure never stops the others.
// Nothing is written for a file that is refused (a secret, too many files for one batch): the checks run before the first write.
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { convertBytes, stagedName, makeBudget, MAX_FILE_BYTES } from './convert/index.mjs';
import { convertUrl, urlStem } from './convert/web.mjs';
import { DepsMissing, plural } from './convert/util.mjs';
import { walk } from '../engine/scripts/lib/fs-safe.mjs';
import { SECRET_PATTERNS } from '../engine/scripts/lib/secrets.mjs';
import { resolvePublic } from '../engine/scripts/adapters/url.mjs';

/** Files one item may bring in at once (the cap handed to the workspace's ingestFolder). */
export const MAX_FOLDER_FILES = 5000;
/** Converted text and bytes one item may hold in memory before the rest is left out (and reported). */
export const MAX_ITEM_BYTES = 200 * 1024 * 1024;
/** Staging lives beside the workspace's other machine-local state, not in sources/exports (which `aik ingest folder` reads by default). */
export const STAGE_DIR = path.join('.aik', 'added');
/** Which staged name belongs to which original; durable (not inside the staging folder), so deleting staging loses nothing. */
export const ORIGINS_FILE = path.join('.aik', 'added-origins.json');
const GIT_HOSTS = new Set(['github.com', 'gitlab.com', 'bitbucket.org']);

// ---- classification ----------------------------------------------------------------------------------------------

/** Is this https URL the address of a code repository (rather than a web page)? `github.com/org/name`, or anything ending `.git`. */
export function isRepoWebUrl(u) {
  const segs = u.pathname.split('/').filter(Boolean);
  if (u.pathname.endsWith('.git')) return segs.length >= 1;
  return GIT_HOSTS.has(u.hostname.toLowerCase()) && segs.length === 2;
}

/** `scheme://user:password@host/...` -> `scheme://host/...`: what may be shown. Applied before anything is classified or printed. */
export const redact = (s) => String(s).replace(/^([a-z][a-z0-9+.-]*:\/\/)[^/?#\s]*@/i, '$1');

/** The host a repository URL would connect to, or null (a local file:// repository has none). */
export function repoHost(item) {
  const s = String(item);
  if (/^file:\/\//i.test(s)) return null;
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(s)) { try { return new URL(s).hostname; } catch { return null; } }
  return /^[^@\s]+@([A-Za-z0-9.-]+):/.exec(s)?.[1] ?? null;
}

/**
 * @returns {{ kind: 'repo-url'|'repo-path'|'web'|'folder'|'file'|'refused'|'missing', item: string, shown: string, why?: string }}
 * `item` is what to use; `shown` is what may be printed (never a password). Nothing here reads a file or the network.
 */
export function classify(item, { cwd = process.cwd(), allowLoopbackHttp = false } = {}) {
  const s = String(item);
  const shown = redact(s);
  if (/^ssh:\/\//i.test(s)) {
    let u = null;
    try { u = new URL(s); } catch { return { kind: 'refused', item: shown, shown, why: 'not a valid ssh address' }; }
    if (u.password) return { kind: 'refused', item: shown, shown, why: 'the address carries a password; aik never stores or sends one. Use a URL without it (git uses your ssh key)' };
  }
  if (/^ssh:\/\/|^file:\/\/\//i.test(s) || /^[A-Za-z0-9._-]+@[A-Za-z0-9.-]+:[^\s]+$/.test(s) && !fs.existsSync(path.resolve(cwd, s))) return { kind: 'repo-url', item: s, shown };
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(s)) {
    let u;
    try { u = new URL(s); } catch { return { kind: 'refused', item: shown, shown, why: 'not a valid web address' }; }
    const loopback = ['localhost', '127.0.0.1', '[::1]'].includes(u.hostname.toLowerCase());
    if (u.protocol === 'http:' && allowLoopbackHttp && loopback && !u.username && !u.password) return { kind: 'web', item: s, shown }; // test hook only: the command line never sets it
    if (u.protocol === 'http:') return { kind: 'refused', item: shown, shown, why: 'only https:// addresses are accepted (the address was not fetched)' };
    if (u.protocol !== 'https:') return { kind: 'refused', item: shown, shown, why: `${u.protocol} addresses are not supported` };
    if (u.username || u.password) return { kind: 'refused', item: shown, shown, why: 'the address carries a user name or password; aik never stores or sends one. Export the page and add the file instead' };
    return { kind: isRepoWebUrl(u) ? 'repo-url' : 'web', item: s, shown };
  }
  const abs = path.resolve(cwd, s);
  let st;
  try { st = fs.statSync(abs); } catch { return { kind: 'missing', item: shown, shown, why: `${abs} does not exist` }; }
  if (st.isDirectory()) return { kind: fs.existsSync(path.join(abs, '.git')) ? 'repo-path' : 'folder', item: s, shown, abs };
  if (st.isFile()) return { kind: 'file', item: s, shown, abs, size: st.size };
  return { kind: 'refused', item: shown, shown, why: 'not a file or folder' };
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
    for (const [fn, name] of [[ingestMod.ingestSource, 'ingestSource'], [folderMod.ingestFolder, 'ingestFolder'], [repoMod.ingestRepos, 'ingestRepos'], [wsMod.loadManifest, 'loadManifest'], [lockMod.lockWorkspace, 'lockWorkspace'], [lockMod.ensureLocallyIgnored, 'ensureLocallyIgnored']]) {
      if (typeof fn !== 'function') throw missing(name);
    }
    return { ingestSource: ingestMod.ingestSource, ingestFolder: folderMod.ingestFolder, ingestRepos: repoMod.ingestRepos, loadManifest: wsMod.loadManifest, lockWorkspace: lockMod.lockWorkspace, ensureLocallyIgnored: lockMod.ensureLocallyIgnored, maybeUpdateCorpusIndex: indexMod.maybeUpdateCorpusIndex };
  } catch (e) {
    if (e.code === 'ERR_MODULE_NOT_FOUND') throw missing(path.basename(String(e.message).match(/'([^']+)'/)?.[1] ?? 'a script'));
    throw e;
  }
}

// ---- staging ---------------------------------------------------------------------------------------------------------

const h6 = (s) => createHash('sha256').update(s).digest('hex').slice(0, 6);
const SLUG_MAX = 56;
const slugOf = (base) => base.toLowerCase().replace(/\.[a-z0-9]{1,5}$/, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, SLUG_MAX) || 'doc';
/** `readme.md` -> `readme-ab12cd.md`; the readable part is cut first so the hash is never what gets truncated and the slug stays distinct. */
function withHash(base, key) {
  const ext = path.posix.extname(base);
  const head = slugOf(base).slice(0, SLUG_MAX - 7).replace(/-+$/, '') || 'doc';
  return `${head}-${h6(key)}${ext}`;
}
const safeSegment = (s) => (s.normalize('NFC').replace(/[^\p{L}\p{N}._ -]/gu, '_').replace(/^\.+/, '').slice(0, 120).trim() || 'file');
const safeRel = (rel) => rel.split('/').filter(Boolean).map(safeSegment).join('/');

function readRegistry(file) {
  try { const v = JSON.parse(fs.readFileSync(file, 'utf8')); return v && typeof v === 'object' && !Array.isArray(v) ? v : {}; } catch { return {}; }
}

function writeRegistry(file, registry) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, `${JSON.stringify(Object.fromEntries(Object.entries(registry).sort()), null, 2)}\n`);
}

/** Write only when the bytes differ, so a re-run leaves the files (and their modified dates) alone. */
function writeIfChanged(file, content) {
  const data = Buffer.isBuffer(content) ? content : Buffer.from(content, 'utf8');
  try { if (fs.readFileSync(file).equals(data)) return false; } catch { /* new file */ }
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, data);
  return true;
}

function secretIn(content) {
  const text = Buffer.isBuffer(content) ? content.toString('utf8') : content;
  for (const [re, label] of SECRET_PATTERNS) if (re.test(text)) return label;
  return null;
}

const notReadLeaf = (name, why) => ({ name, format: 'file', status: 'not-read', why, meta: {}, gaps: [], notes: [] });

// ---- one item -------------------------------------------------------------------------------------------------------

/** A leaf's identity is the file it came from (and its path inside an archive), so one file given twice is one source. */
function withKeys(leaves, name, abs) {
  return leaves.map((l) => ({ ...l, key: `${abs}${l.name.slice(name.length)}` }));
}

const leafBytes = (l) => (l.status === 'passthrough' ? l.bytes.length : l.markdown?.length ?? 0);

/**
 * The leaves of one file or folder, read from disk one file at a time with ONE archive budget for the whole item. A folder is walked;
 * hidden entries and node_modules are not entered, and the count says so. Converted content is held in memory until the item is staged,
 * so it is capped (`maxItemBytes`) for a single file and for a folder alike: the size of the next file is checked BEFORE it is read, and
 * what does not fit is named as not read, with what to do, rather than dropped quietly. A single named file over the cap is refused.
 */
async function readLeaves(c, { limits }) {
  const maxFiles = limits.maxFiles ?? MAX_FOLDER_FILES;
  const maxBytes = limits.maxItemBytes ?? MAX_ITEM_BYTES;
  const budget = makeBudget(limits.archive);
  const mb = Math.round(maxBytes / 1048576) || 1;
  const tooBig = (why) => `${why}: this command holds at most ${mb} MB of converted text per item. Split it, or add the part that matters`;
  let held = 0;
  const convert = async (name, abs) => {
    const size = fs.statSync(abs).size;
    if (size > MAX_FILE_BYTES) return [notReadLeaf(name, `larger than ${MAX_FILE_BYTES / 1048576} MB; split it, or add the part that matters`)];
    if (held + size > maxBytes) return null; // would not fit: not read at all
    const got = withKeys(await convertBytes({ name, buffer: fs.readFileSync(abs), budget }), name, abs);
    const grew = got.reduce((n, l) => n + leafBytes(l), 0);
    if (held + grew > maxBytes) return [{ ...notReadLeaf(name, tooBig(`converted it is ${Math.ceil(grew / 1048576)} MB, over the item's remaining room`)), failed: true }];
    held += grew;
    return got;
  };
  if (c.kind === 'file') {
    const got = await convert(path.basename(c.abs), c.abs);
    return { leaves: got ?? [{ ...notReadLeaf(path.basename(c.abs), tooBig(`the file is ${Math.ceil(c.size / 1048576)} MB`)), failed: true }], hidden: 0 };
  }
  const all = walk(c.abs, { skipDirs: ['node_modules'] });
  const files = all.filter((rel) => !rel.split('/').some((seg) => seg.startsWith('.')));
  const hidden = all.length - files.length;
  if (files.length > maxFiles) throw new Error(`${files.length} files is more than the ${maxFiles} this command takes in one go. Split the folder, or add the important parts one by one.`);
  const leaves = [];
  for (let i = 0; i < files.length; i++) {
    const got = await convert(files[i], path.join(c.abs, files[i]));
    if (got === null) {
      const rest = files.slice(i);
      leaves.push(notReadLeaf(`${rest.length} more file${rest.length === 1 ? '' : 's'} (${rest.slice(0, 3).join(', ')}${rest.length > 3 ? ', ...' : ''})`, `left out: this command holds at most ${mb} MB of converted text per item and the next file does not fit. Run the command again on the rest (what is already in stays as it is)`));
      break;
    }
    leaves.push(...got);
  }
  return { leaves, hidden };
}

const TRUST_NOTE = /^cannot tell whether a person wrote it/;
const DATE_NOTE = /^date unknown/;

/**
 * Check, stage and bring in `leaves`. Nothing is written until every check has passed: the batch must fit the workspace's cap, and a
 * file whose text looks like a credential is refused here (the workspace's own guard refuses the same, and runs again). A refused file
 * leaves no staged copy, and an item folder left empty is removed.
 * Returns one entry per leaf: { display, status: 'added'|'updated'|'unchanged'|'not-read'|'failed', id?, gaps, notes, why? }.
 */
async function bringIn({ ws, api, itemKey, stem, leaves, registry, manifestById, opts, limits }) {
  const itemDir = path.join(ws, STAGE_DIR, `${slugOf(stem)}-${h6(itemKey)}`);
  const cap = limits.maxFiles ?? MAX_FOLDER_FILES;
  const out = new Array(leaves.length).fill(null);
  const plan = []; // { leaf, index }
  leaves.forEach((leaf, index) => {
    if (leaf.status === 'note') { out[index] = { display: leaf.name, status: 'note', gaps: [], notes: leaf.notes ?? [] }; return; }
    if (leaf.status === 'not-read') { out[index] = { display: leaf.name, status: leaf.failed ? 'failed' : 'not-read', gaps: leaf.gaps ?? [], notes: leaf.notes ?? [], why: leaf.why }; return; }
    const hit = secretIn(leaf.status === 'passthrough' ? leaf.bytes : leaf.markdown);
    if (hit) { out[index] = { display: leaf.name, status: 'failed', gaps: [], notes: [], why: `looks like it contains a credential (${hit}); delete it from the original (and change it, if it is real) and run this again. Nothing was written for this file` }; return; }
    plan.push({ leaf, index });
  });
  if (plan.length > cap) {
    // one batch is one call of the workspace's ingestFolder, which refuses more than its cap: say so before writing anything
    for (const { leaf, index } of plan) out[index] = { display: leaf.name, status: 'failed', gaps: [], notes: [], why: `${plan.length} files is more than the ${cap} one batch takes; nothing was written. Split the archive or folder and add the parts` };
    return out;
  }
  if (!plan.length) return out;

  const changed = new Map(); // slug -> the registry value before this batch (undefined: none), restored for a refused file
  const remember = (slug) => { if (!changed.has(slug)) changed.set(slug, registry[slug]); };
  const staged = new Map(); // staged rel path -> { leaf, index, slug }
  for (const { leaf, index } of plan) {
    let rel = safeRel(stagedName(leaf.name, leaf.status));
    const dir = path.posix.dirname(rel);
    let base = path.posix.basename(rel);
    const key = leaf.key ?? `${itemKey}::${leaf.name}`;
    const bytes = leaf.status === 'passthrough' ? leaf.bytes : Buffer.from(leaf.markdown, 'utf8');
    const digest = createHash('sha256').update(bytes).digest('hex');
    let slug = slugOf(base);
    // a name belongs to another origin if the registry says so; with no registry entry (a fresh clone, a deleted file) the committed
    // manifest decides: the same name holding the same bytes is this source again, anything else is somebody else's
    const taken = (x, b) => (registry[x] ? registry[x] !== key : Boolean(manifestById.get(x)) && !(manifestById.get(x).location === b && manifestById.get(x).content_hash === digest));
    if (taken(slug, base)) {
      base = withHash(base, key);
      slug = slugOf(base);
    }
    remember(slug);
    registry[slug] = key;
    rel = dir === '.' ? base : `${dir}/${base}`;
    writeIfChanged(path.join(itemDir, rel), bytes);
    staged.set(rel, { leaf, index, slug });
  }
  const restore = (slug) => { if (changed.get(slug) === undefined) delete registry[slug]; else registry[slug] = changed.get(slug); };
  let rows;
  try {
    ({ rows } = await api.ingestFolder(ws, itemDir, { ingestSource: api.ingestSource, trust: opts.trust, date: opts.date, note: opts.note, maxFiles: cap + 100 }));
  } catch (e) {
    fs.rmSync(itemDir, { recursive: true, force: true });
    for (const slug of changed.keys()) restore(slug);
    throw e;
  }
  const byFile = new Map(rows.map((r) => [r.file, r]));
  for (const [rel, { leaf, index, slug }] of staged) {
    const r = byFile.get(rel);
    const rowNotes = r?.notes ?? [];
    const notes = [...(leaf.notes ?? []), ...rowNotes.filter((n) => !TRUST_NOTE.test(n) && !DATE_NOTE.test(n))];
    if (!r || r.result === 'skipped') {
      // refused by the workspace: its message says nothing was written, so the staged copy goes too
      fs.rmSync(path.join(itemDir, rel), { force: true });
      restore(slug);
      out[index] = { display: leaf.name, status: 'failed', gaps: leaf.gaps ?? [], notes, why: r?.why ?? 'it was not picked up after conversion' };
    } else out[index] = { display: leaf.name, status: r.result, id: r.id, gaps: leaf.gaps ?? [], notes, format: leaf.format, sawTrust: rowNotes.some((n) => TRUST_NOTE.test(n)) };
  }
  if (fs.existsSync(itemDir) && !walk(itemDir).length) fs.rmSync(itemDir, { recursive: true, force: true });
  return out;
}

// ---- the whole command -----------------------------------------------------------------------------------------------

/**
 * @param {object} p
 * @param {string} p.ws                 the workspace folder
 * @param {string[]} p.items
 * @param {object} [p.fetchOptions]     test hooks of the url adapter (transport, resolve, allowLoopbackHttp); the command line passes none
 * @param {object} [p.limits]           maxFiles, maxItemBytes, archive: { maxEntries, maxBytes, maxDepth } (tests lower them)
 * @returns {Promise<{ results: object[], counts: object, failed: number }>}
 */
export async function ingestMixed({ ws, items, trust, date, note, cwd = process.cwd(), noIndex = false, fetchOptions = {}, limits = {}, say = console.log, warn = console.error }) {
  const api = await workspaceApi(ws);
  const release = api.lockWorkspace(ws, 'ingest');
  try {
    api.ensureLocallyIgnored(ws, `${STAGE_DIR.split(path.sep).join('/')}/`, 'aik staged copies (added by aik)');
    api.ensureLocallyIgnored(ws, ORIGINS_FILE.split(path.sep).join('/'), 'aik staged copies (added by aik)');
    const registryFile = path.join(ws, ORIGINS_FILE);
    const registry = readRegistry(registryFile);
    let before = JSON.stringify(registry);
    const manifestById = new Map(api.loadManifest(ws).sources.map((s) => [s.id, s]));
    const opts = { trust, date, note };
    const results = [];
    let sawTrust = false;
    for (const item of items) {
      const c = classify(item, { cwd, allowLoopbackHttp: Boolean(fetchOptions.allowLoopbackHttp) });
      const r = { item: c.shown, kind: c.kind, entries: [], hidden: 0 };
      results.push(r);
      try {
        if (c.kind === 'refused' || c.kind === 'missing') {
          r.entries.push({ display: c.shown, status: 'failed', gaps: [], notes: [], why: c.why });
        } else if (c.kind === 'repo-url' || c.kind === 'repo-path') {
          const host = c.kind === 'repo-url' ? repoHost(c.item) : null;
          if (host) {
            // the same address rules as a web page; git itself resolves the name again, so this is a check at the door, not a lock (aik ingest repo <url> is the way to a git server on a private network)
            try { await resolvePublic(host, { resolve: fetchOptions.resolve, allowLoopbackHttp: fetchOptions.allowLoopbackHttp }); } catch (e) {
              throw new Error(`${e.message}. For a git server on a private network, use: aik ingest repo <url>`);
            }
          }
          const { rows } = await api.ingestRepos(ws, [c.item], { ingestSource: api.ingestSource, options: { note } }); // trust is not passed: a repository stays "code"
          for (const row of rows) {
            if (row.status === 'failed') r.entries.push({ display: redact(row.input), status: 'failed', gaps: [], notes: [], why: redact(row.message) });
            else r.entries.push({ display: redact(row.input), status: { ingested: 'added', refreshed: 'updated', unchanged: 'unchanged' }[row.status], id: row.id, gaps: [], notes: row.notes ?? [], format: 'repo', detail: `code repository at ${row.commit}${row.clone ? ` (${row.cloned ? 'cloned' : 'clone kept'} at ${row.clone})` : ''}` });
          }
        } else if (c.kind === 'web') {
          const leaf = await convertUrl(c.item, fetchOptions);
          const leaves = leaf.status === 'converted' ? [{ ...leaf, name: `${urlStem(c.item)}.md` }] : [{ ...leaf, name: c.shown }];
          r.entries.push(...await bringIn({ ws, api, itemKey: c.item, stem: urlStem(c.item), leaves, registry, manifestById, opts, limits }));
          for (const e of r.entries) if (e.status === 'added' || e.status === 'updated' || e.status === 'unchanged') e.display = c.shown;
        } else {
          const { leaves, hidden } = await readLeaves(c, { limits });
          r.hidden = hidden;
          r.entries.push(...await bringIn({ ws, api, itemKey: c.abs, stem: path.basename(c.abs), leaves, registry, manifestById, opts, limits }));
        }
      } catch (e) {
        if (e instanceof DepsMissing) throw e;
        r.entries.push({ display: c.shown, status: 'failed', gaps: [], notes: [], why: redact(String(e.message ?? e).split('\n')[0]) });
      }
      // a file the person named on its own that gave nothing is a failure, not a quiet "not read"
      if ((c.kind === 'file' || c.kind === 'web') && r.entries.length === 1 && r.entries[0].status === 'not-read') r.entries[0].status = 'failed';
      for (const e of r.entries) if (e.sawTrust) sawTrust = true;
      if (JSON.stringify(registry) !== before) { writeRegistry(registryFile, registry); before = JSON.stringify(registry); }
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
