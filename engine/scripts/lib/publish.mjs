// Shared by the publishers: which pages go out, the checks that must pass first, and the
// Markdown bundle target. (The Docusaurus site is lib/site.mjs, Confluence is lib/confluence.mjs.)
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { walk, safeJoin, writeFileEnsured, isInside, today } from './fs-safe.mjs';
import { splitFrontmatter } from './frontmatter.mjs';
import { SECRET_PATTERNS } from './secrets.mjs';
import { git } from './git.mjs';
import { neutraliseMarkdown, isSafeHref } from './render.mjs';

/** Only these top-level folders can be published. sources/ and .aik/ never are. */
export const PUBLISHABLE_ROOTS = ['kb', 'roles', 'work', 'findings'];

/**
 * Cautious defaults. open-questions names colleagues; doc-vs-code lists mismatches that a
 * person has not yet decided. Both stay inside the team unless the team opts in.
 */
export const DEFAULT_INCLUDE = ['kb/**', 'roles/**'];
export const DEFAULT_EXCLUDE = ['kb/open-questions.md', 'kb/doc-vs-code.md'];

const MARKER_FILE = '.aik-publish';
const MAX_PAGE_BYTES = 2 * 1024 * 1024;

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
      throw new Error(`include: "${g}" is not publishable. Only ${PUBLISHABLE_ROOTS.join('/, ')}/ can be published; sources/ and .aik/ never are.`);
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

const RESERVED_OUT = ['kb', 'roles', 'sources', 'work', 'findings', 'scripts', 'templates', '.aik', '.git', '.cursor', '.github', 'publish'];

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
