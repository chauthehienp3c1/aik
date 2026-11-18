// Newcomer sections of the automatic site sidebar (used when the workspace has no publish/site-plan.json).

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
