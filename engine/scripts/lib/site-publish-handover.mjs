// When the workspace sets a publish-site adapter (skill, MCP or CLI), aik exports Markdown + manifests and hands off to the team publisher.
import path from 'node:path';
import { writeFileEnsured, today } from './fs-safe.mjs';
import { buildMarkdownBundle } from './publish.mjs';
import { buildSidebar } from './site.mjs';
import { resolveAdapter, providerLabel, providerStatus } from './adapters.mjs';

export const ADAPTER_KEY = 'publish-site';
export const DEFAULT_HANDOVER_DIR = '_site-handover';
export const HANDOVER_MARKER = '.aik-publish-handover';

/** Team publisher is active when resolveAdapter picks skill, mcp or cli (not manual, own or off). */
export function handoverAdapterActive(resolved) {
  if (!resolved) return false;
  const { kind } = resolved.provider ?? {};
  return kind === 'skill' || kind === 'mcp' || kind === 'cli';
}

export function resolvePublishSiteAdapter(ws, { env = process.env, config } = {}) {
  return resolveAdapter(ws, ADAPTER_KEY, { env, config });
}

/**
 * Plain Markdown pages + README (via buildMarkdownBundle) plus sidebar and index manifests for the team publisher.
 * Returns { outRel, abs, manifestPath, adapterLabel, skillPath? }.
 */
export function exportSiteHandover(ws, {
  pages,
  left,
  outRel,
  team,
  commit,
  stamp,
  config,
  adapter,
  roleOrder = [],
}) {
  const bundle = buildMarkdownBundle(ws, { pages, left, outRel, team, commit, stamp });
  const abs = bundle.abs;
  writeFileEnsured(path.join(abs, HANDOVER_MARKER), `Created by "aik publish site" (publish-site adapter handover). Your team's publisher owns the next step. Edit the workspace and publish again.\n`);
  const sidebar = buildSidebar(pages, { roleOrder });
  writeFileEnsured(path.join(abs, 'sidebars.generated.json'), `${JSON.stringify(sidebar, null, 2)}\n`);
  const manifest = {
    kind: 'aik-publish-handover',
    workspace: path.resolve(ws),
    workspace_name: config.workspace ?? path.basename(ws),
    team,
    commit,
    exported: today(),
    export_dir: bundle.out,
    adapter: {
      key: ADAPTER_KEY,
      provider: providerLabel(adapter.provider),
      origin: adapter.origin,
      from: adapter.from,
      ...(adapter.provider.kind === 'skill' ? { skill_path: adapter.provider.path, skill_name: adapter.provider.name } : {}),
      ...(adapter.provider.kind === 'mcp' ? { mcp_server: adapter.provider.server } : {}),
      ...(adapter.provider.kind === 'cli' ? { cli_command: adapter.provider.command } : {}),
    },
    pages: pages.map((p) => ({ rel: p.rel, title: p.title })),
    sidebar,
  };
  const manifestPath = 'aik-publish-index.json';
  writeFileEnsured(path.join(abs, manifestPath), `${JSON.stringify(manifest, null, 2)}\n`);
  return {
    outRel: bundle.out,
    abs,
    manifestPath,
    adapterLabel: providerLabel(adapter.provider),
    skillPath: adapter.provider.kind === 'skill' ? adapter.provider.path : null,
    pageCount: pages.length,
  };
}

/** Lines printed for agents and humans after a handover export. */
export function formatHandoverLines(result, ws) {
  const L = [
    'Handover: publish-site adapter is set; aik did not build or deploy a site.',
    `  adapter: ${result.adapterLabel}`,
    `  export_dir: ${result.outRel}/`,
    `  workspace: ${path.resolve(ws)}`,
    `  manifest: ${result.outRel}/${result.manifestPath}`,
  ];
  if (result.skillPath) L.push(`  team_skill: ${result.skillPath}/SKILL.md (read and follow it using the export dir above)`);
  else L.push('  next: follow your team publish skill or tool with the export dir above.');
  L.push('Nothing was pushed and no repository setting was changed.');
  return L;
}

/** Refuse Docusaurus-only flags when the handover path is active. */
export function refuseHandoverIncompatibleFlags(args) {
  if (args.values.deploy) throw new Error('publish-site adapter is set: aik only exports Markdown for your team publisher. Do not run --deploy; deploy with your team skill.');
  if (args.values.template !== undefined) throw new Error('publish-site adapter is set: aik does not use a Docusaurus template. Remove --template.');
  if (args.values.serve) throw new Error('publish-site adapter is set: aik does not serve a site. Use your team publisher after the handover export.');
}

/** Ensure the adapter provider is usable before exporting. */
export function assertHandoverAdapterUsable(ws, adapter, { env = process.env } = {}) {
  const st = providerStatus(ws, ADAPTER_KEY, adapter.provider, { env });
  if (st.level === 'warn') throw new Error(`publish-site adapter is set but not usable: ${st.text}. Fix it with aik adapters, or remove it to use aik's Docusaurus publisher.`);
}