// Shared by the publishers: which pages go out, the checks that must pass first, and the
// Markdown bundle and static site targets. (Confluence is in lib/confluence.mjs.)
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { walk, safeJoin, writeFileEnsured, isInside, today } from './fs-safe.mjs';
import { splitFrontmatter } from './frontmatter.mjs';
import { parse } from './yaml-lite.mjs';
import { SECRET_PATTERNS } from './secrets.mjs';
import { git } from './git.mjs';
import { parseMarkdown, renderHtml, escapeHtml, neutraliseMarkdown, isSafeHref } from './render.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));

/** Only these top-level folders can be published. sources/ and .atlas/ never are. */
export const PUBLISHABLE_ROOTS = ['kb', 'roles', 'work', 'findings'];

/**
 * Cautious defaults. open-questions names colleagues; doc-vs-code lists mismatches that a
 * person has not yet decided. Both stay inside the team unless the team opts in.
 */
export const DEFAULT_INCLUDE = ['kb/**', 'roles/**'];
export const DEFAULT_EXCLUDE = ['kb/open-questions.md', 'kb/doc-vs-code.md'];

const MARKER_FILE = '.atlas-publish';
const MAX_PAGE_BYTES = 2 * 1024 * 1024;
const NAME_RE = /^[a-z0-9][a-z0-9-]{0,40}$/;

export function globToRegExp(glob) {
  let re = '';
  for (let i = 0; i < glob.length; i++) {
    const c = glob[i];
    if (c === '*' && glob[i + 1] === '*') { re += '.*'; i++; if (glob[i + 1] === '/') i++; }
    else if (c === '*') re += '[^/]*';
    else if (c === '?') re += '[^/]';
    else re += c.replace(/[.+^${}()|[\]\\]/g, '\\$&');
  }
  return new RegExp(`^${re}$`);
}

function checkGlobs(globs, what) {
  for (const g of globs) {
    if (typeof g !== 'string' || g.includes('..') || path.isAbsolute(g) || g.includes('\\')) throw new Error(`${what}: "${g}" is not a valid pattern`);
    if (what === 'include' && !PUBLISHABLE_ROOTS.includes(g.split('/')[0])) {
      throw new Error(`include: "${g}" is not publishable. Only ${PUBLISHABLE_ROOTS.join('/, ')}/ can be published; sources/ and .atlas/ never are.`);
    }
  }
}

const firstHeading = (body) => /^#\s+(.+?)\s*$/m.exec(body)?.[1];

/** Pages chosen by include/exclude. Returns { pages, left } where left explains every page not taken. */
export function gatherPages(ws, { include = DEFAULT_INCLUDE, exclude = DEFAULT_EXCLUDE } = {}) {
  checkGlobs(include, 'include');
  checkGlobs(exclude, 'exclude');
  const inc = include.map(globToRegExp);
  const exc = exclude.map(globToRegExp);
  const pages = [];
  const left = [];
  for (const root of PUBLISHABLE_ROOTS) {
    const dir = path.join(ws, root);
    for (const rel of walk(dir)) {
      if (!rel.endsWith('.md')) continue;
      const wsRel = `${root}/${rel}`;
      if (!inc.some((r) => r.test(wsRel))) continue;
      if (exc.some((r) => r.test(wsRel))) { left.push({ rel: wsRel, why: 'excluded' }); continue; }
      const file = safeJoin(ws, root, rel);
      if (fs.statSync(file).size > MAX_PAGE_BYTES) { left.push({ rel: wsRel, why: 'larger than 2 MB' }); continue; }
      const text = fs.readFileSync(file, 'utf8');
      let fm;
      try { fm = splitFrontmatter(text); } catch (e) { throw new Error(`${wsRel}: ${e.message}`); }
      if (fm.data?.status === 'placeholder') { left.push({ rel: wsRel, why: 'placeholder (not filled in yet)' }); continue; }
      const title = fm.data?.title ?? firstHeading(fm.body) ?? path.basename(rel, '.md');
      pages.push({ rel: wsRel, text, data: fm.data, body: fm.body, title: String(title) });
    }
  }
  pages.sort((a, b) => (a.rel === 'kb/index.md' ? -1 : b.rel === 'kb/index.md' ? 1 : a.rel.localeCompare(b.rel)));
  return { pages, left };
}

/** Every publisher calls this first. Returns the lint-kb output on failure so the person can see why. */
export function lintGate(ws) {
  const r = spawnSync(process.execPath, [safeJoin(ws, 'scripts', 'lint-kb.mjs'), '--workspace', ws], { encoding: 'utf8', timeout: 300000 });
  if (r.status === 0) return { ok: true };
  return { ok: false, output: `${r.stdout ?? ''}${r.stderr ?? ''}`.trim() };
}

/** A second look for secrets in exactly what is about to leave the workspace. */
export function scanForSecrets(pages) {
  const hits = [];
  for (const p of pages) {
    for (const [re, label] of SECRET_PATTERNS) if (re.test(p.text)) hits.push(`${p.rel}: ${label}`);
  }
  return hits;
}

export function currentCommit(ws) {
  try { return git(['-C', ws, 'rev-parse', '--short', 'HEAD']).trim(); } catch { return 'unknown'; }
}

/** Resolve a link from one page to another; unresolved ones are collected, never guessed. */
export function makeLinker(pagesByRel, fromRel, { onTarget, unresolved }) {
  return (href) => {
    if (href.startsWith('#')) return { href };
    if (/^[A-Za-z][A-Za-z0-9+.-]*:/.test(href)) return isSafeHref(href) ? { href } : null;
    const [pathPart, frag] = href.split('#');
    if (pathPart === '') return { href };
    let target;
    try { target = path.posix.normalize(path.posix.join(path.posix.dirname(fromRel), decodeURI(pathPart))); } catch { return null; }
    const page = pagesByRel.get(target);
    if (!page) { unresolved.push({ from: fromRel, href }); return null; }
    return onTarget(page, frag ? `#${frag.replace(/[^A-Za-z0-9_-]/g, '-')}` : '');
  };
}

// ---- output folder ----

const RESERVED_OUT = ['kb', 'roles', 'sources', 'work', 'findings', 'scripts', 'templates', '.atlas', '.git', '.cursor', '.github', 'publish'];

/**
 * Where output goes. Must be a folder inside the workspace that is not part of the workspace's
 * own content. An existing non-empty folder is only reused if an earlier publish created it
 * (it holds a marker file), so a person's own folder is never emptied.
 */
export function prepareOut(ws, outRel) {
  if (typeof outRel !== 'string' || outRel.trim() === '' || path.isAbsolute(outRel)) throw new Error(`The output folder must be a relative path inside the workspace (got "${outRel}")`);
  const abs = safeJoin(ws, outRel);
  const rel = path.relative(ws, abs).split(path.sep);
  if (rel[0] === '' || rel[0] === '.' || RESERVED_OUT.includes(rel[0])) {
    throw new Error(`"${outRel}" is part of the workspace itself; pick another output folder (for example _site)`);
  }
  if (fs.existsSync(abs)) {
    if (!fs.statSync(abs).isDirectory()) throw new Error(`${outRel} exists and is not a folder`);
    const entries = fs.readdirSync(abs);
    if (entries.length && !entries.includes(MARKER_FILE)) {
      throw new Error(`${outRel} already has files that a publish did not create. Choose an empty or new folder with --out, or remove it yourself.`);
    }
    for (const e of entries) fs.rmSync(path.join(abs, e), { recursive: true, force: true });
  }
  return abs;
}

function writeOut(abs, relPath, content) {
  const target = safeJoin(abs, relPath);
  if (!isInside(abs, target)) throw new Error(`Refusing to write outside the output folder: ${relPath}`);
  writeFileEnsured(target, content);
}

const markerText = (target) => `Created by "node scripts/publish.mjs ${target}". This folder is a generated copy: do not edit it; edit the workspace and publish again. It is emptied on every run.\n`;

// ---- Markdown bundle ----

export function buildMarkdownBundle(ws, { pages, left, outRel, team, commit }) {
  const abs = prepareOut(ws, outRel);
  writeOut(abs, MARKER_FILE, markerText('markdown'));
  for (const p of pages) writeOut(abs, p.rel, `${neutraliseMarkdown(p.text).replace(/\n*$/, '\n')}`);
  const listing = pages.map((p) => `- [${p.title.replace(/[[\]]/g, '')}](${p.rel.split('/').map(encodeURIComponent).join('/')})`).join('\n');
  writeOut(abs, 'README.md', [
    `# ${team} knowledge base (Markdown copy)`,
    '',
    `Generated from the \`${path.basename(ws)}\` workspace at commit \`${commit}\` on ${today()}.`,
    'This is a read-only copy. Do not edit these files: edit the workspace and publish again. Every page shows its review status under its title.',
    '',
    listing,
    '',
  ].join('\n'));
  return { out: outRel, written: pages.length + 2, left };
}

// ---- static site ----

const TEMPLATE_VARS = ['site_title', 'page_title', 'content', 'nav', 'meta', 'footer', 'root', 'mermaid', 'generated'];
const RAW_VARS = new Set(['content', 'nav', 'meta', 'mermaid', 'generated']); // built by the engine and already escaped
const ASSET_EXT = new Set(['.css', '.png', '.jpg', '.jpeg', '.gif', '.webp', '.ico', '.woff', '.woff2', '.txt']);
const SETTINGS_KEYS = ['title', 'footer', 'mermaid_script'];
const LIMITS = { template: 200 * 1024, css: 500 * 1024, asset: 5 * 1024 * 1024, assets: 20 * 1024 * 1024 };

export const DEFAULT_TEMPLATE_DIR = '.atlas/publishers/pages/default';

/** Folder of a template: "default" is the engine's; any other name is a team folder at publish/<name>/. */
export function templateDir(ws, name) {
  if (name === 'default') return safeJoin(ws, DEFAULT_TEMPLATE_DIR);
  if (!NAME_RE.test(name)) throw new Error(`Template name "${name}" must be lowercase letters, digits and hyphens`);
  return safeJoin(ws, 'publish', name);
}

function readLimited(file, max, what) {
  const st = fs.lstatSync(file);
  if (!st.isFile()) throw new Error(`${what} must be a regular file (symlinks are not followed)`);
  if (st.size > max) throw new Error(`${what} is larger than ${Math.round(max / 1024)} KB`);
  return fs.readFileSync(file);
}

export function loadTemplate(ws, name) {
  const dir = templateDir(ws, name);
  if (!fs.existsSync(dir)) {
    throw new Error(name === 'default'
      ? `The default template is missing (${DEFAULT_TEMPLATE_DIR}). Run "atlas upgrade" or "atlas doctor".`
      : `Template "${name}" not found. Expected a folder publish/${name}/ with template.html (start one with: node scripts/publish.mjs template ${name}).`);
  }
  const where = name === 'default' ? 'the default template' : `publish/${name}`;
  const htmlFile = path.join(dir, 'template.html');
  if (!fs.existsSync(htmlFile)) throw new Error(`${where} has no template.html`);
  const html = readLimited(htmlFile, LIMITS.template, `${where}/template.html`).toString('utf8');
  const used = [...html.matchAll(/\{\{\s*([^}]*?)\s*\}\}/g)].map((m) => m[1]);
  const unknown = [...new Set(used.filter((v) => !TEMPLATE_VARS.includes(v)))];
  if (unknown.length) throw new Error(`${where}/template.html uses unknown placeholder(s): ${unknown.map((u) => `{{${u}}}`).join(', ')}. Allowed: ${TEMPLATE_VARS.map((v) => `{{${v}}}`).join(' ')}`);
  if (!used.includes('content')) throw new Error(`${where}/template.html must contain {{content}}`);

  const cssFile = path.join(dir, 'style.css');
  const css = fs.existsSync(cssFile) ? readLimited(cssFile, LIMITS.css, `${where}/style.css`) : Buffer.alloc(0);

  let settings = {};
  const setFile = path.join(dir, 'settings.yaml');
  if (fs.existsSync(setFile)) {
    const parsed = parse(readLimited(setFile, 20 * 1024, `${where}/settings.yaml`).toString('utf8')) ?? {};
    if (typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error(`${where}/settings.yaml must be a mapping`);
    const bad = Object.keys(parsed).filter((k) => !SETTINGS_KEYS.includes(k));
    if (bad.length) throw new Error(`${where}/settings.yaml: unknown setting(s) ${bad.join(', ')}. Allowed: ${SETTINGS_KEYS.join(', ')}`);
    for (const k of ['title', 'footer']) if (parsed[k] !== undefined && (typeof parsed[k] !== 'string' || parsed[k].length > 200)) throw new Error(`${where}/settings.yaml: ${k} must be text up to 200 characters`);
    if (parsed.mermaid_script !== undefined && !/^https:\/\/[^\s"'<>]+$/.test(String(parsed.mermaid_script))) throw new Error(`${where}/settings.yaml: mermaid_script must be an https:// address`);
    settings = parsed;
  }

  const assets = [];
  const assetsDir = path.join(dir, 'assets');
  let total = 0;
  for (const rel of walk(assetsDir)) {
    const ext = path.extname(rel).toLowerCase();
    if (!ASSET_EXT.has(ext)) throw new Error(`${where}/assets/${rel}: ${ext || 'this'} files are not copied. Allowed: ${[...ASSET_EXT].join(' ')} (no scripts or SVG).`);
    const data = readLimited(path.join(assetsDir, rel), LIMITS.asset, `${where}/assets/${rel}`);
    total += data.length;
    if (total > LIMITS.assets) throw new Error(`${where}/assets is larger than 20 MB in total`);
    assets.push({ rel, data });
  }
  return { name, html, css, settings, assets };
}

/** Copy the default template into publish/<name>/ so a team can edit its own. */
export function startTemplate(ws, name) {
  if (name === 'default') throw new Error('"default" is the engine\'s template and cannot be edited; choose another name');
  const dest = templateDir(ws, name);
  if (fs.existsSync(dest)) throw new Error(`publish/${name} already exists; nothing was changed`);
  const src = templateDir(ws, 'default');
  for (const rel of walk(src)) writeFileEnsured(safeJoin(dest, rel), fs.readFileSync(path.join(src, rel)));
  return dest;
}

function fill(html, vars) {
  return html.replace(/\{\{\s*([^}]*?)\s*\}\}/g, (_, k) => (RAW_VARS.has(k) ? vars[k] : escapeHtml(vars[k])));
}

const EVIDENCE_LABEL = { verified: 'Verified', 'documented-only': 'Documented only', inferred: 'Inferred' };

function metaLine(data) {
  if (!data?.evidence && !data?.verified_at) return '';
  const parts = [];
  if (data.evidence) parts.push(`<span class="evidence evidence-${escapeHtml(String(data.evidence).replace(/[^a-z-]/g, ''))}">${escapeHtml(EVIDENCE_LABEL[data.evidence] ?? data.evidence)}</span>`);
  const v = data.verified_at;
  if (v?.date) parts.push(`checked ${escapeHtml(String(v.date))}${v.commit ? ` at commit ${escapeHtml(String(v.commit))}` : ''}`);
  return `<p class="meta">${parts.join(' &middot; ')}</p>`;
}

const outPathOf = (rel) => (rel === 'kb/index.md' ? 'index.html' : rel.replace(/\.md$/, '.html'));
const relativeUrl = (fromOut, toOut) => {
  const r = path.posix.relative(path.posix.dirname(fromOut), toOut);
  return r === '' ? path.posix.basename(toOut) : r;
};

function navHtml(pages, fromOut) {
  const groups = new Map();
  for (const p of pages) {
    const parts = p.rel.split('/');
    const label = p.rel === 'kb/index.md' ? '' : parts.length > 2 ? parts.slice(0, -1).join('/') : parts[0];
    if (!groups.has(label)) groups.set(label, []);
    groups.get(label).push(p);
  }
  const out = ['<nav>'];
  const rank = (l) => (l === '' ? 0 : l === 'kb' ? 1 : 2);
  const ordered = [...groups].sort((a, b) => rank(a[0]) - rank(b[0]) || a[0].localeCompare(b[0]));
  for (const [label, list] of ordered) {
    if (label) out.push(`<h2>${escapeHtml(label)}</h2>`);
    out.push('<ul>');
    for (const p of list) out.push(`<li><a href="${escapeHtml(relativeUrl(fromOut, outPathOf(p.rel)))}">${escapeHtml(p.rel === 'kb/index.md' ? 'Home' : p.title)}</a></li>`);
    out.push('</ul>');
  }
  out.push('</nav>');
  return out.join('\n');
}

export function buildSite(ws, { pages, left, outRel, template, team, commit }) {
  const abs = prepareOut(ws, outRel);
  const byRel = new Map(pages.map((p) => [p.rel, p]));
  const siteTitle = template.settings.title ?? `${team} knowledge base`;
  const footer = template.settings.footer ?? '';
  const unresolved = [];
  const generated = `<p class="generated">Generated from the ${escapeHtml(path.basename(ws))} workspace at commit ${escapeHtml(commit)} on ${today()}. This is a copy: do not edit it; edit the workspace and publish again.</p>`;
  const mermaid = template.settings.mermaid_script
    ? `<script src="${escapeHtml(template.settings.mermaid_script)}"></script>\n<script>mermaid.initialize({ startOnLoad: true });</script>`
    : '';

  writeOut(abs, MARKER_FILE, markerText('pages'));
  writeOut(abs, '.nojekyll', '');
  writeOut(abs, 'assets/style.css', template.css);
  for (const a of template.assets) writeOut(abs, `assets/${a.rel}`, a.data);

  const pageList = pages.slice();
  if (!byRel.has('kb/index.md')) {
    // No index page selected: give the site a front page that lists what it has.
    const links = pageList.map((p) => `- [${p.title.replace(/[[\]]/g, '')}](${path.posix.relative('kb', p.rel)})`).join('\n');
    pageList.unshift({ rel: 'kb/index.md', title: 'Home', data: null, body: `# ${team} knowledge base\n\n${links}\n`, text: '' });
    byRel.set('kb/index.md', pageList[0]);
  }
  for (const p of pageList) {
    const here = outPathOf(p.rel);
    const link = makeLinker(byRel, p.rel, {
      unresolved,
      onTarget: (page, frag) => ({ href: relativeUrl(here, outPathOf(page.rel)) + frag }),
    });
    const { html } = renderHtml(parseMarkdown(p.body), { link });
    const depth = here.split('/').length - 1;
    const doc = fill(template.html, {
      site_title: siteTitle,
      page_title: p.title,
      content: html,
      nav: navHtml(pageList, here),
      meta: metaLine(p.data),
      footer,
      root: depth ? '../'.repeat(depth) : './',
      mermaid: html.includes('class="mermaid"') ? mermaid : '',
      generated,
    });
    writeOut(abs, here, `<!-- Generated by "atlas publish pages" from ${p.rel}. Do not edit. -->\n${doc}`);
  }
  return { out: outRel, written: pageList.length, left, unresolved };
}
