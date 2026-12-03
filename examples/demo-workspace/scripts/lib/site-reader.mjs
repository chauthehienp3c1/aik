// Reader aids for the Docusaurus site (presentation "site" only): a summary box under the title, a flow diagram and step cards for
// numbered procedures, glossary tips on the first use of a term, and long pages split into parts at their "## " headings.
// Everything here works on plain Markdown (the template builds with markdown.format "md"): no MDX, no JSX. Text that reaches HTML
// goes through attr() or a strict character filter, so nothing from a page can open a tag.
import path from 'node:path';

export const SPLIT_WORDS = 1500;
const FENCE = /^\s*(`{3,}|~{3,})/;
const WORDS_PER_MINUTE = 220;
const SOURCES_HEADING = /^## Sources\s*$/;

const attr = (s) => String(s).replace(/[&<>"'`]/g, (c) => `&#${c.charCodeAt(0)};`);
const plain = (s) => String(s).replace(/\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/<[^>]*>/g, '').replace(/[*_`~]/g, '').trim();

/** Lines outside fenced code blocks, as a mask: true where the line is prose. */
function proseMask(lines) {
  let fence = null;
  return lines.map((l) => {
    const m = FENCE.exec(l);
    if (fence) { if (m && m[1][0] === fence[0] && m[1].length >= fence.length) fence = null; return false; }
    if (m) { fence = m[1]; return false; }
    return true;
  });
}

export function wordCount(text) {
  const lines = String(text).split('\n');
  const mask = proseMask(lines);
  return lines.filter((_, i) => mask[i]).join(' ').split(/\s+/).filter((w) => /[\p{L}\p{N}]/u.test(w)).length;
}

export const readingMinutes = (text) => Math.max(1, Math.round(wordCount(text) / WORDS_PER_MINUTE));

/** The summary box: who the page is for, reading time, last checked. The page's own summary line is already shown under the title. */
export function summaryBoxLines(data, body) {
  const facts = [];
  const roles = Array.isArray(data?.roles) ? data.roles.filter((r) => typeof r === 'string' && r.trim()) : [];
  if (roles.length) facts.push(`<strong>For</strong> ${attr(roles.join(', '))}`);
  facts.push(`<strong>Reading time</strong> ${readingMinutes(body)} min`);
  const checked = data?.verified_at?.date;
  if (typeof checked === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(checked)) facts.push(`<strong>Last checked</strong> ${checked}`);
  return [
    '<div class="aik-page-summary">',
    `<p class="aik-page-summary__facts">${facts.join(' · ')}</p>`,
    '</div>',
    '',
  ];
}

// ---- procedures --------------------------------------------------------------------------------------------------------------------

const STEP = /^(\d{1,3})[.)]\s+(.+)$/;
const MIN_STEPS = 3;
const MAX_STEPS = 12;

const mermaidLabel = (s) => {
  const t = plain(s).replace(/[^\p{L}\p{N} ,.:\-/'?!()]/gu, ' ').replace(/\s+/g, ' ').trim();
  return (t.length > 48 ? `${t.slice(0, 45).trim()}...` : t).replace(/'/g, '’') || 'Step';
};

/**
 * Top-level numbered lists of 3 to 12 steps in prose: [{ start, items }] (start = index of the first step line). A list in the Sources
 * section, or in a section that already has a diagram of its own, is not a procedure to draw.
 */
export function findProcedures(lines) {
  const mask = proseMask(lines);
  const found = [];
  let cur = null;
  let skipSection = false;
  const close = () => { if (cur && !skipSection && cur.items.length >= MIN_STEPS && cur.items.length <= MAX_STEPS) found.push(cur); cur = null; };
  for (let i = 0; i < lines.length; i += 1) {
    const l = lines[i];
    if (mask[i] && /^#{1,6} /.test(l)) { close(); skipSection = SOURCES_HEADING.test(l); }
    if (!mask[i] && /^\s*(`{3,}|~{3,})mermaid\b/.test(l)) skipSection = true;
    if (!mask[i]) { if (cur && !/^\s/.test(l)) close(); continue; }
    const m = STEP.exec(l);
    if (m) { if (!cur) cur = { start: i, items: [] }; cur.items.push(m[2]); continue; }
    if (cur && (l.trim() === '' || /^\s{2,}\S/.test(l))) continue;
    close();
  }
  close();
  return found;
}

/** A flow diagram and a step-card marker above each procedure. The list itself stays: without JavaScript it reads as before. */
export function addProcedureAids(lines) {
  const procs = findProcedures(lines);
  if (!procs.length) return lines;
  const out = lines.slice();
  for (const { start, items } of procs.reverse()) {
    const nodes = items.map((t, i) => `  s${i + 1}["${i + 1}. ${mermaidLabel(t)}"]`);
    const edges = items.slice(1).map((_, i) => `  s${i + 1} --> s${i + 2}`);
    out.splice(start, 0, '```mermaid', 'flowchart LR', ...nodes, ...edges, '```', '', '<div class="aik-steps-marker"></div>', '');
  }
  return out;
}

// ---- glossary ----------------------------------------------------------------------------------------------------------------------

export const GLOSSARY_REL = 'kb/glossary.md';

/** Terms from a glossary page: table rows "| Term | Definition |" or list items "- **Term**: definition" (also " - " / " — "). */
export function parseGlossary(body) {
  const terms = new Map();
  const lines = String(body ?? '').split('\n');
  const mask = proseMask(lines);
  lines.forEach((l, i) => {
    if (!mask[i]) return;
    let m = /^\|\s*([^|]+?)\s*\|\s*([^|]+?)\s*\|/.exec(l);
    if (m && !/^[-: ]+$/.test(m[1]) && !/^term$/i.test(plain(m[1]))) { terms.set(plain(m[1]), plain(m[2])); return; }
    m = /^[-*]\s+\*\*(.+?)\*\*\s*(?::|—|–|-)\s*(.+)$/.exec(l);
    if (m) terms.set(plain(m[1]), plain(m[2]));
  });
  for (const [k, v] of terms) if (k.length < 2 || k.length > 60 || !v) terms.delete(k);
  return terms;
}

const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Wrap the first prose use of each term in an <abbr> with its definition. Headings, tables, code, links and HTML are left alone. */
export function addGlossaryTips(lines, terms) {
  if (!terms?.size) return lines;
  const mask = proseMask(lines);
  const left = new Map(terms);
  return lines.map((l, i) => {
    if (!left.size || !mask[i] || /^\s*(#|\||<|>|\[\^)/.test(l)) return l;
    const SKIP = /(`[^`]*`|\[[^\]]*\]\([^)]*\)|<[^>]+>[^<]*<\/abbr>|<[^>]+>|&#?\w+;|https?:\/\/\S+)/;
    let out = l;
    for (const [term, def] of [...left].sort((a, b) => b[0].length - a[0].length)) {
      const re = new RegExp(`(^|[^\\p{L}\\p{N}])(${escapeRe(term)})(?![\\p{L}\\p{N}])`, 'u');
      const parts = out.split(SKIP);
      for (let p = 0; p < parts.length; p += 2) {
        if (!re.test(parts[p])) continue;
        parts[p] = parts[p].replace(re, (_, pre, t) => `${pre}<abbr class="aik-term" title="${attr(def)}">${t}</abbr>`);
        left.delete(term);
        break;
      }
      out = parts.join('');
    }
    return out;
  });
}

// ---- splitting long pages ----------------------------------------------------------------------------------------------------------

/** The anchor Docusaurus gives a heading (github-slugger rules, close enough for headings in plain text). */
export function headingSlug(text) {
  return plain(text).normalize('NFC').toLowerCase().replace(/[^\p{L}\p{N}\s_-]/gu, '').trim().replace(/\s/g, '-');
}


/**
 * Split one generated doc at its "## " headings when its prose is over SPLIT_WORDS words and it has at least two such sections.
 * The page keeps its address: it becomes the overview (front matter, title, header, intro, a list of the parts, Sources, the
 * generated-copy note). Each part is <page>/<slug>.md with the Sources section repeated, so its source markers still resolve on the page.
 * Returns null when the doc stays whole, else { parent, parts, anchors } (anchors: heading slug -> part path).
 */
export function splitDoc(doc) {
  const text = doc.text;
  const fmEnd = text.indexOf('\n---\n', 4);
  if (!text.startsWith('---\n') || fmEnd < 0) return null;
  const fm = text.slice(0, fmEnd + 5);
  const lines = text.slice(fmEnd + 5).split('\n');
  if (wordCount(lines.join('\n')) <= SPLIT_WORDS) return null;
  const mask = proseMask(lines);
  const heads = lines.map((l, i) => (mask[i] && /^## \S/.test(l) && !SOURCES_HEADING.test(l) ? i : -1)).filter((i) => i >= 0);
  if (heads.length < 2) return null;
  const srcAt = lines.findIndex((l, i) => mask[i] && SOURCES_HEADING.test(l));
  const footAt = lines.findIndex((l, i) => l === '---' && /^\*Generated from `/.test(lines[i + 2] ?? ''));
  const bodyEnd = [srcAt, footAt].filter((i) => i > heads[heads.length - 1]).sort((a, b) => a - b)[0] ?? lines.length;
  const sources = srcAt >= 0 ? lines.slice(srcAt, footAt > srcAt ? footAt : lines.length) : [];
  const foot = footAt > heads[heads.length - 1] ? lines.slice(footAt) : [];
  const base = doc.path.replace(/\.md$/, '');
  const used = new Set();
  const title = /^title: (.+)$/m.exec(fm)?.[1] ?? JSON.stringify(path.posix.basename(base));
  const parts = heads.map((h, k) => {
    const heading = lines[h].slice(3).trim();
    const stem = headingSlug(heading).slice(0, 80).replace(/-+$/, '');
    let slug = stem || `part-${k + 1}`;
    for (let n = 2; used.has(slug); n += 1) slug = `${stem || 'part'}-${n}`;
    used.add(slug);
    const end = k + 1 < heads.length ? heads[k + 1] : bodyEnd;
    const body = lines.slice(h + 1, end).map((l, i) => (mask[h + 1 + i] && /^#{3,} /.test(l) ? l.replace(/^#(#+) /, '$1 ') : l));
    const partFm = ['---', `id: ${JSON.stringify(slug)}`, `title: ${JSON.stringify(plain(heading))}`, `sidebar_position: ${k + 1}`, '---'];
    const partText = [...partFm, `# ${heading}`, '', `*Part ${k + 1} of ${heads.length} of [${plain(JSON.parse(title))}](../${path.posix.basename(base)}.md).*`, '', ...body.map((l, i) => (mask[h + 1 + i] ? relativeDeeper(l) : l)), '', ...sources.map(relativeDeeper), ...foot];
    return { path: `${base}/${slug}.md`, heading, slug, anchor: headingSlug(heading), text: `${partText.join('\n').replace(/\s*$/, '')}\n`, from: h, to: end };
  });
  const anchors = new Map();
  for (const p of parts) {
    anchors.set(p.anchor, p.path);
    for (let i = p.from; i < p.to; i += 1) if (mask[i] && /^#{3,} \S/.test(lines[i])) anchors.set(headingSlug(lines[i].replace(/^#+ /, '')), p.path);
  }
  const list = parts.map((p, k) => `${k + 1}. [${plain(p.heading)}](${path.posix.basename(base)}/${p.slug}.md) · ${readingMinutes(p.text)} min`);
  const parentLines = [...lines.slice(0, heads[0]), '## In this guide', '', `This page is long, so it is split into ${parts.length} parts. Read them in order, or jump to the one you need.`, '', ...list, '', ...sources, ...foot];
  const parent = { path: doc.path, text: `${fm}${parentLines.join('\n').replace(/\s*$/, '')}\n` };
  return { parent, parts: parts.map(({ path: p, text: t }) => ({ path: p, text: t })), anchors };
}

/** Relative Markdown link and image targets, and relative href/src attributes, one folder deeper ("../" added). */
function relativeDeeper(line) {
  const rel = (t) => (!t || t.startsWith('#') || t.startsWith('/') || /^[A-Za-z][A-Za-z0-9+.-]*:/.test(t) ? t : `../${t}`);
  return line
    .replace(/(\]\()([^)\s]*)/g, (_, a, t) => `${a}${rel(t)}`)
    .replace(/\b(href|src)="([^"]*)"/g, (_, a, t) => `${a}="${rel(t)}"`);
}

/** Links "x.md#anchor" (from any doc) that point at a section now in a part are pointed at the part. */
function relinkAnchors(doc, moved, parentOf) {
  const dir = path.posix.dirname(doc.path);
  return {
    ...doc,
    text: doc.text.replace(/\]\(([^)\s#]*)#([^)\s]+)\)/g, (all, target, frag) => {
      const abs = target ? path.posix.normalize(path.posix.join(dir, target)) : (parentOf.get(doc.path) ?? doc.path);
      const to = moved.get(abs)?.get(frag);
      if (!to) return all;
      return to === doc.path ? `](#${frag})` : `](${path.posix.relative(dir, to)}#${frag})`;
    }),
  };
}

/** Split every long doc. Returns { docs, splits } (splits: parent path -> part paths, in order). */
export function splitLongDocs(docs, { skip = new Set() } = {}) {
  const out = [];
  const splits = new Map();
  const moved = new Map();
  const parentOf = new Map();
  for (const doc of docs) {
    const s = skip.has(doc.path) ? null : splitDoc(doc);
    if (!s) { out.push(doc); continue; }
    out.push(s.parent, ...s.parts);
    const label = plain(JSON.parse(/^title: (.+)$/m.exec(doc.text)?.[1] ?? '""')) || doc.path;
    splits.set(doc.path, { label, parts: s.parts.map((p) => p.path) });
    moved.set(doc.path, s.anchors);
    for (const p of s.parts) parentOf.set(p.path, doc.path);
  }
  if (!moved.size) return { docs: out, splits };
  return { docs: out.map((d) => relinkAnchors(d, moved, parentOf)), splits };
}

/** In the sidebar, a split page becomes a category: the overview is its link, the parts its items. */
export function expandSplitPages(sidebar, splits) {
  if (!splits?.size) return sidebar;
  const ids = new Map([...splits].map(([p, s]) => [p.replace(/\.md$/, ''), s]));
  const walk = (items) => items.map((item) => {
    if (typeof item === 'string' && ids.has(item)) {
      const s = ids.get(item);
      return { type: 'category', label: s.label, collapsed: true, link: { type: 'doc', id: item }, items: s.parts.map((x) => x.replace(/\.md$/, '')) };
    }
    if (item && typeof item === 'object' && Array.isArray(item.items)) return { ...item, items: walk(item.items) };
    return item;
  });
  return walk(sidebar);
}
