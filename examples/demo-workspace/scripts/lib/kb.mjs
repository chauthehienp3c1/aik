// Reading kb/ pages: shared by build-index, check-stale and lint-kb.
import fs from 'node:fs';
import path from 'node:path';
import { walk } from './fs-safe.mjs';
import { splitFrontmatter } from './frontmatter.mjs';

export const INDEX_FILE = 'kb/index.md';

/** Every Markdown page under kb/ except the generated index. */
export function listPages(ws) {
  const kbDir = path.join(ws, 'kb');
  const pages = [];
  for (const rel of walk(kbDir)) {
    if (!rel.endsWith('.md')) continue;
    const wsRel = `kb/${rel}`;
    if (wsRel === INDEX_FILE) continue;
    const text = fs.readFileSync(path.join(kbDir, rel), 'utf8');
    const page = { rel: wsRel, kbRel: rel, text, data: null, body: text, bodyStartLine: 1, error: null };
    try {
      Object.assign(page, splitFrontmatter(text));
    } catch (e) {
      page.error = e.message;
      page.errorLine = e.line ?? 1;
    }
    pages.push(page);
  }
  return pages;
}

const DIR_KIND = {
  system: 'component',
  flows: 'flow',
  domain: 'domain',
  decisions: 'decision',
  delivery: 'delivery',
  current: 'current',
};

/** Page kind: explicit frontmatter `kind`, else from the folder, else from the file name. */
export function kindOf(page) {
  if (page.data?.kind) return page.data.kind;
  const [first, ...rest] = page.kbRel.split('/');
  if (rest.length === 0) return first === 'orientation.md' ? 'overview' : 'reference';
  if (first === 'system' && /^(map|system-map|overview)\.md$/.test(rest.join('/'))) return 'system-map';
  return DIR_KIND[first] ?? 'reference';
}

export const TOPICS = [
  ['start', 'Start here'],
  ['system', 'System'],
  ['flows', 'Flows'],
  ['domain', 'Domain'],
  ['decisions', 'Decisions'],
  ['delivery', 'Delivery'],
  ['current', 'Current work'],
  ['gaps', 'Risks and gaps'],
  ['other', 'Other'],
];

export function topicOf(page) {
  const parts = page.kbRel.split('/');
  if (parts.length === 1) {
    if (['orientation.md', 'glossary.md'].includes(parts[0])) return 'start';
    if (['risks-and-debt.md', 'doc-vs-code.md', 'open-questions.md'].includes(parts[0])) return 'gaps';
    return 'other';
  }
  return TOPICS.some(([k]) => k === parts[0]) ? parts[0] : 'other';
}

export function isPlaceholder(page) {
  return page.data?.status === 'placeholder';
}

/** A page the engine writes from other files (kb/doc-vs-code.md from findings/). It has no citations or review records of its own. */
export function isGenerated(page) {
  return Boolean(page.data?.generated);
}
