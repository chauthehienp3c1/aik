// When the workspace sets a publish-site adapter (skill, MCP or CLI), aik exports a processed bundle and hands off to the team publisher.
import path from 'node:path';
import { resolveField, resolveProfile } from './profile.mjs';
import { resolveAdapter, providerLabel, providerStatus } from './adapters.mjs';
import { resolveTeamSkillPath } from './adapters.mjs';
import { buildHandoverBundle, HANDOVER_MARKER } from './site-handover-bundle.mjs';

export { HANDOVER_MARKER };
export const DEFAULT_HANDOVER_DIR = '_site-handover';
export const ADAPTER_KEY = 'publish-site';

/** Same convertPages options as the Docusaurus site path in publish.mjs. */
export function siteConvertOpts(config, entry, { ws, commit, stamp, left, sitePlan = null }) {
  return {
    workspace: config.workspace,
    team: config.team,
    commit,
    stamp,
    left,
    ws,
    siteUx: true,
    clickableCitations: entry.clickable_citations !== false,
    field: resolveField(config),
    profile: resolveProfile(config),
    gitlabHosts: Array.isArray(entry.gitlab_hosts) ? entry.gitlab_hosts : [],
    sitePlan,
  };
}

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
 * Processed publish handover bundle v1 (no npm, no template).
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
  entry = {},
  siteStamp = null,
  engineVersion,
  sitePlan = null,
}) {
  let teamSkillPath = null;
  if (adapter.provider?.kind === 'skill') {
    const r = resolveTeamSkillPath(ws, adapter.provider);
    if (!r.ok) throw new Error(`publish-site adapter is set but not usable: ${r.problem}`);
    teamSkillPath = r.path;
  }
  const bundle = buildHandoverBundle(ws, {
    pages, left, outRel, team, workspace: config.workspace, commit, stamp, config, adapter,
    entry, siteStamp, engineVersion, teamSkillPath, sitePlan,
  });
  return {
    outRel: bundle.outRel,
    abs: bundle.abs,
    manifestPath: bundle.manifestPath,
    adapterLabel: providerLabel(adapter.provider),
    skillPath: teamSkillPath,
    pageCount: bundle.pageCount,
    left: bundle.left,
    unresolved: bundle.unresolved,
    handover: bundle.handover,
  };
}

/** Lines printed for agents and humans after a handover export. */
export function formatHandoverLines(result, ws) {
  const L = [
    'Handover: publish-site adapter is set; aik did not build or deploy a site.',
    `  adapter: ${result.adapterLabel}`,
    `  export_dir: ${result.outRel}/`,
    `  bundle_dir: ${result.outRel}/`,
    `  workspace: ${path.resolve(ws)}`,
    `  manifest: ${result.outRel}/${result.manifestPath}`,
    `  pages: ${result.pageCount} published · ${result.left?.length ?? 0} left out · ${result.unresolved?.length ?? 0} unresolved link(s)`,
  ];
  if (result.skillPath) L.push(`  team_skill: ${result.skillPath} (read and follow it; your skill owns template, build, preview and deploy)`);
  else if (result.adapterLabel?.startsWith('cli:')) {
    L.push('  note: aik does not run cli adapters; invoke your command with the export_dir and manifest above.');
  } else if (result.adapterLabel?.startsWith('mcp:')) {
    L.push('  note: aik does not invoke MCP servers; use your MCP tool with the export_dir and manifest above.');
  } else L.push('  next: follow your team publish skill with the export dir above.');
  L.push('Nothing was pushed and no repository setting was changed.');
  return L;
}

/** Refuse Docusaurus-only flags when the handover path is active. */
export function refuseHandoverIncompatibleFlags(args) {
  if (args.values.deploy) throw new Error('publish-site adapter is set: aik only exports a handover bundle for your team publisher. Do not run --deploy; deploy with your team skill.');
  if (args.values.template !== undefined) throw new Error('publish-site adapter is set: aik does not use a Docusaurus template. Remove --template.');
  if (args.values.serve) throw new Error('publish-site adapter is set: aik does not serve a site. Use your team publisher after the handover export.');
}

/** Ensure the adapter provider is usable before exporting. */
export function assertHandoverAdapterUsable(ws, adapter, { env = process.env } = {}) {
  if (adapter.provider?.kind === 'skill') {
    const r = resolveTeamSkillPath(ws, adapter.provider);
    if (!r.ok) throw new Error(`publish-site adapter is set but not usable: ${r.problem}. Fix it with aik adapters, or remove it to use aik's Docusaurus publisher.`);
    return;
  }
  const st = providerStatus(ws, ADAPTER_KEY, adapter.provider, { env });
  if (st.level === 'warn') throw new Error(`publish-site adapter is set but not usable: ${st.text}. Fix it with aik adapters, or remove it to use aik's Docusaurus publisher.`);
}