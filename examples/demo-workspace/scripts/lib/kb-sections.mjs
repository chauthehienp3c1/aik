// Knowledge-base topic sections for status, publish, and the newcomer site sidebar.
import fs from 'node:fs';
import path from 'node:path';
import { listPages, isPlaceholder, TOPICS, topicOf } from './kb.mjs';
import { loadManifest } from './workspace.mjs';

const docPath = (rel) => (rel.startsWith('kb/') ? rel.slice(3) : rel);

/** Published-site newcomer sections for the software profile (order and labels). */
export const NEWCOMER_SECTIONS = [
  { key: 'start', label: 'Start here' },
  { key: 'system', label: 'System and services' },
  { key: 'flows', label: 'Business logic and flows' },
  { key: 'work', label: 'What the team is working on' },
  { key: 'reference', label: 'Glossary and reference' },
];

/** Same sections with field-neutral labels, for knowledge.profile: general. */
export const NEUTRAL_NEWCOMER_SECTIONS = [
  { key: 'start', label: 'Start here' },
  { key: 'system', label: 'How it is organised' },
  { key: 'flows', label: 'How work flows' },
  { key: 'work', label: 'Current work' },
  { key: 'reference', label: 'Reference' },
];

/** Section keys and order never change; only the labels follow the profile. */
export function newcomerSections(profile = 'software') {
  return profile === 'general' ? NEUTRAL_NEWCOMER_SECTIONS : NEWCOMER_SECTIONS;
}

/** Map a published kb page to a newcomer sidebar section (null = not in the kb tree). */
export function newcomerSectionOf(rel) {
  const short = docPath(rel);
  if (rel === 'kb/aik-all-pages.md') return null;
  if (short === 'orientation.md' || short === 'start-here.md') return 'start';
  if (short === 'glossary.md') return 'reference';
  if (['open-questions.md', 'doc-vs-code.md', 'risks-and-debt.md'].includes(short)) return 'reference';
  const top = short.split('/')[0];
  if (top === 'system') return 'system';
  if (top === 'flows' || top === 'domain') return 'flows';
  if (top === 'current' || top === 'delivery' || top === 'decisions') return 'work';
  if (!short.includes('/')) return 'reference';
  return null;
}

const INGEST_HINTS = {
  start: 'Write kb/orientation.md via /aik-onboard stage 1 (ingest repos first).',
  system: 'Ingest service repos (`aik ingest repo …`), then `/aik-learn` or /aik-onboard for kb/system/<repo>.md pages.',
  flows: 'Trace a main path with templates/service-flow.md → kb/flows/<repo>-<flow>.md; cite ingested code.',
  domain: 'BA/product onboarding writes kb/domain/ from product sources.',
  decisions: 'Ingest merged PRs (`aik ingest github-pr owner/repo --id …`) and record decisions under kb/decisions/.',
  delivery: 'Developer/QA onboarding fills kb/delivery/ from README and CI ingests.',
  current: 'Ingest github-pr exports and repo snapshots; refresh kb/current/overview.md after sync.',
  gaps: 'Run /aik-onboard or /aik-ask for open questions and risks pages.',
};

function pagesByTopic(ws) {
  const out = new Map(TOPICS.map(([k]) => [k, { filled: [], placeholder: [] }]));
  for (const p of listPages(ws)) {
    if (p.error || !p.data) continue;
    const t = topicOf(p);
    if (!out.has(t)) continue;
    (isPlaceholder(p) ? out.get(t).placeholder : out.get(t).filled).push(p);
  }
  return out;
}

/**
 * Sections with no filled pages: what's missing and how to ingest or write them.
 * `publishedRels` limits the "filled" check to pages that would publish.
 */
export function kbSectionGaps(ws, { publishedRels = null } = {}) {
  const byTopic = pagesByTopic(ws);
  const manifest = loadManifest(ws, { check: false });
  const manifestTypes = new Set(manifest.sources.map((s) => s.type));
  const gaps = [];

  for (const [key, title] of TOPICS) {
    if (key === 'other') continue;
    const { filled, placeholder } = byTopic.get(key) ?? { filled: [], placeholder: [] };
    const pubFilled = publishedRels
      ? filled.filter((p) => publishedRels.has(p.rel))
      : filled;
    if (pubFilled.length) continue;
    const hintKey = key === 'gaps' ? 'gaps' : key;
    let hint = INGEST_HINTS[hintKey] ?? INGEST_HINTS.system;
    if (key === 'current' && !manifestTypes.has('github-pr')) {
      hint = `${hint} (no github-pr source registered yet — add one in aik.config.yaml).`;
    }
    if (key === 'decisions' && !manifestTypes.has('github-pr')) {
      hint = `${hint} Register github-pr sources for merged decision PRs.`;
    }
    gaps.push({
      topic: key,
      title,
      placeholderCount: placeholder.length,
      hint,
    });
  }
  return gaps;
}

/** Service pages that cite no linked flow under kb/flows/ (learn outline follow-up). */
export function serviceFlowLinkGaps(ws) {
  const gaps = [];
  const kbDir = path.join(ws, 'kb');
  const flowsDir = path.join(kbDir, 'flows');
  const flowFiles = fs.existsSync(flowsDir)
    ? fs.readdirSync(flowsDir).filter((f) => f.endsWith('.md'))
    : [];
  for (const p of listPages(ws)) {
    if (p.error || !p.data || isPlaceholder(p)) continue;
    const m = /^system\/(.+)\.md$/.exec(p.kbRel);
    if (!m) continue;
    const repo = m[1];
    const body = p.body ?? '';
    const linked = flowFiles.some((f) => body.includes(`kb/flows/${f}`) || body.includes(`flows/${f.replace(/\.md$/, '')}`));
    const expectedPrefix = `${repo}-`;
    const hasFlowFile = flowFiles.some((f) => f.startsWith(expectedPrefix));
    if (!linked && !hasFlowFile) {
      gaps.push({
        service: p.rel,
        suggest: `kb/flows/${repo}-<flow>.md (templates/service-flow.md)`,
      });
    }
  }
  return gaps;
}

/** Short text for a sidebar section from page summaries (never invented). */
export function sectionSummaryFromPages(pages, maxLen = 220) {
  const parts = [];
  for (const p of pages) {
    const s = typeof p.data?.summary === 'string' ? p.data.summary.trim() : '';
    if (s && !/^not filled in yet/i.test(s)) parts.push(s.replace(/\.$/, ''));
  }
  if (!parts.length) return 'Pages in this section.';
  const text = parts.slice(0, 3).join('; ');
  return text.length <= maxLen ? text : `${text.slice(0, maxLen - 1)}…`;
}

export function formatKbSectionGaps(gaps, { prefix = 'KB sections with no published content' } = {}) {
  if (!gaps.length) return [];
  const lines = [`${prefix}:`];
  for (const g of gaps) {
    const ph = g.placeholderCount ? ` (${g.placeholderCount} placeholder(s) in workspace)` : '';
    lines.push(`  - ${g.title}${ph}: ${g.hint}`);
  }
  return lines;
}

export function formatServiceFlowGaps(gaps) {
  if (!gaps.length) return [];
  return [
    'Service pages without a linked kb/flows/ page:',
    ...gaps.map((g) => `  - ${g.service} → add ${g.suggest}`),
  ];
}