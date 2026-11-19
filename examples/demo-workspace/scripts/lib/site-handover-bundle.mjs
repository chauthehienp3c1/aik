// Generator-neutral publish handover bundle (no npm, no template).
import fs from 'node:fs';
import path from 'node:path';
import { writeFileEnsured, today, isInside, safeJoin } from './fs-safe.mjs';
import { prepareOut, resolvePageTitle } from './publish.mjs';
import { convertPages, buildSidebar, docPathOf } from './site.mjs';
import { publishStats, pageEvidenceLabel, sectionOf, ALL_PAGES_REL } from './site-ux.mjs';
import { reviewState } from './status.mjs';
import { siteConvertOpts } from './site-publish-handover.mjs';

export const HANDOVER_MARKER = '.aik-publish-handover';
const HANDOVER_SCHEMA = 1;

function stripDocusaurusFrontmatter(docText) {
  const m = /^---\n[\s\S]*?\n---\n([\s\S]*)$/.exec(docText);
  return m ? m[1] : docText;
}

function neutralPageMarkdown(doc, page) {
  const body = stripDocusaurusFrontmatter(doc.text).replace(/\s*$/, '\n');
  const fm = ['---', `title: ${JSON.stringify(resolvePageTitle(page))}`];
  const desc = page.data?.summary;
  if (typeof desc === 'string' && desc.trim()) fm.push(`description: ${JSON.stringify(desc.trim().slice(0, 300))}`);
  const sec = sectionOf(page.rel);
  if (sec !== '—') fm.push(`section: ${JSON.stringify(sec)}`);
  fm.push('---');
  return `${fm.join('\n')}\n${body}`;
}

function writeBundleFile(abs, relPath, content) {
  const target = safeJoin(abs, relPath);
  if (!isInside(abs, target)) throw new Error(`Refusing to write outside the handover folder: ${relPath}`);
  writeFileEnsured(target, content);
}

/**
 * Processed site pages + handover.json. Runs convertPages (links, citations, landing, link check).
 */
export function buildHandoverBundle(ws, {
  pages, left, outRel, team, workspace, commit, stamp, config, adapter,
  entry = {}, siteStamp, engineVersion,
  teamSkillPath = null,
  sitePlan = null,
}) {
  const abs = prepareOut(ws, outRel, { marker: HANDOVER_MARKER });
  writeBundleFile(abs, HANDOVER_MARKER, `Created by "aik publish site" (publish-site adapter handover). Your team's publisher owns the next step. Edit the workspace and publish again.\n`);

  const convertOpts = siteConvertOpts(config, entry, { ws, commit, stamp: siteStamp, left, sitePlan });
  const { docs, pages: all, unresolved, navbar } = convertPages(pages, { ...convertOpts, presentation: 'plain' });
  const clickableCitations = convertOpts.clickableCitations;
  const gitlabHosts = convertOpts.gitlabHosts;
  const stats = publishStats(ws, all, left);
  const sidebar = buildSidebar(all, { siteUx: true, profile: convertOpts.profile, plan: sitePlan });

  const byRel = new Map(all.map((p) => [p.rel, p]));
  const pageIndex = [];
  for (const doc of docs) {
    const page = all.find((p) => docPathOf(p.rel) === doc.path);
    if (!page) continue;
    const relPath = `pages/${page.rel}`;
    writeBundleFile(abs, relPath, neutralPageMarkdown(doc, page));
    const human = page.data && page.body != null && reviewState(page.data, page.body).human === 'current';
    pageIndex.push({
      rel: page.rel,
      path: relPath,
      title: resolvePageTitle(page),
      section: sectionOf(page.rel),
      kind: page.rel.startsWith('kb/') ? 'kb' : path.posix.dirname(page.rel).split('/')[0] ?? '—',
      evidence: pageEvidenceLabel(page),
      checked: page.data?.verified_at?.date ?? '—',
      human_reviewed: human ? 'yes' : 'no',
    });
  }

  const landingPage = docs.find((d) => d.path === 'index.md');
  const allPagesDoc = docs.find((d) => d.path === 'aik-all-pages.md');
  const handover = {
    schema_version: HANDOVER_SCHEMA,
    kind: 'aik-publish-handover',
    engine_version: engineVersion,
    generated_at: today(),
    workspace_name: config.workspace ?? path.basename(ws),
    team,
    commit,
    adapter: {
      key: 'publish-site',
      provider: adapter.provider?.kind ?? 'skill',
      label: adapter.provider?.name ?? adapter.provider?.command ?? adapter.provider?.server,
      origin: adapter.origin,
      from: adapter.from,
    },
    pages: pageIndex,
    nav: navbar,
    sidebar,
    site_plan: sitePlan,
    landing: { rel: 'kb/index.md', path: 'pages/kb/index.md', markdown_path: 'pages/kb/index.md' },
    all_pages: { rel: ALL_PAGES_REL, path: `pages/${ALL_PAGES_REL}`, markdown_path: `pages/${ALL_PAGES_REL}` },
    citation_policy: { clickable_citations: clickableCitations, gitlab_hosts: gitlabHosts },
    sources: stats.sources.map((s) => ({
      id: s.id,
      type: s.type,
      commit: s.commit ? String(s.commit).slice(0, 7) : null,
      last_sync: s.fetched ?? null,
    })),
    counts: {
      published: docs.length,
      left_out: left.length,
      open_questions: stats.openQuestions,
      findings: stats.findings,
      unresolved_links: unresolved.length,
      ...(stats.coverage
        ? { doc_citation_pct: stats.coverage.doc_pct, inventory_citation_pct: stats.coverage.inventory_pct }
        : {}),
      ...(stats.inventory?.length ? { inventory_repos: stats.inventory.length } : {}),
    },
    left_out: left.map((l) => ({ rel: l.rel, reason: l.why })),
    team_skill: teamSkillPath,
    bundle_dir: outRel,
    manifest: 'handover.json',
  };

  writeBundleFile(abs, 'handover.json', `${JSON.stringify(handover, null, 2)}\n`);
  writeBundleFile(abs, 'sidebars.generated.json', `${JSON.stringify(sidebar, null, 2)}\n`);
  writeBundleFile(abs, 'sidebars/docusaurus.json', `${JSON.stringify(sidebar, null, 2)}\n`);
  const legacyIndex = {
    kind: 'aik-publish-handover',
    schema_version: HANDOVER_SCHEMA,
    workspace: path.resolve(ws),
    export_dir: outRel,
    manifest: `${outRel}/handover.json`,
    pages: pageIndex.map((p) => ({ rel: p.rel, title: p.title })),
    sidebar,
  };
  writeBundleFile(abs, 'aik-publish-index.json', `${JSON.stringify(legacyIndex, null, 2)}\n`);
  writeBundleFile(abs, 'README.md', [
    '# aik publish handover',
    '',
    'Generated by `aik publish site` when a **publish-site** adapter (skill, MCP or CLI) is configured.',
    'aik does not build or deploy a site; your team publish skill consumes this bundle.',
    '',
    '- `handover.json` — manifest (pages, nav, sidebar, counts, citation policy).',
    `- \`pages/\` — processed Markdown (${pageIndex.length} page(s); links resolved or demoted).`,
    '- `sidebars.generated.json` — legacy Docusaurus-shaped sidebar (convenience only).',
    '',
    'Edit the workspace and run publish again; this folder is replaced on each export.',
    '',
  ].join('\n'));

  return {
    outRel,
    abs,
    manifestPath: 'handover.json',
    handover,
    pageCount: docs.length,
    left,
    unresolved,
    landingText: landingPage?.text ?? '',
    allPagesText: allPagesDoc?.text ?? '',
    samplePagePath: pageIndex[0]?.path ?? null,
  };
}