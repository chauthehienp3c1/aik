// Resolve `process.env.*` references in a Docusaurus template config for `aik publish site` (staging copy only).
import fs from 'node:fs';
import path from 'node:path';
import { CONFIG_FILES } from './site-template-adapt.mjs';
import { parseRemote } from './own.mjs';
import { readYamlFile, replaceTopLevelBlock, loadConfig } from './workspace.mjs';
import { stringify } from './yaml-lite.mjs';

/** Distinct exit when the agent must ask for template env vars. */
export const EXIT_SITE_TEMPLATE_ENV = 12;

const ENV_REF = /process\.env(?:\?\.)?(?:\.([A-Z_][A-Z0-9_]*)|\[['"]([A-Z_][A-Z0-9_]*)['"]\])/g;
const IMPORT_RE = /(?:require\s*\(\s*|(?:import|export)\s+[^'"]*from\s+)(['"])(\.\.?\/[^'"]+)\1/g;
const RESOLVE_EXT = ['.js', '.cjs', '.mjs', '.ts', ''];

function readText(file) {
  try { return fs.readFileSync(file, 'utf8'); } catch { return ''; }
}

function resolveImport(fromDir, spec) {
  const base = path.resolve(fromDir, spec);
  if (fs.existsSync(base) && fs.statSync(base).isFile()) return base;
  for (const ext of RESOLVE_EXT) {
    const p = base + ext;
    if (fs.existsSync(p) && fs.statSync(p).isFile()) return p;
  }
  return null;
}

/** Collect env var names from docusaurus.config.* and static local imports. */
export function scanTemplateEnvRefs(workdir) {
  const configName = CONFIG_FILES.find((n) => fs.existsSync(path.join(workdir, n)));
  if (!configName) return [];
  const queue = [path.join(workdir, configName)];
  const seenFiles = new Set();
  const names = new Set();
  while (queue.length) {
    const file = queue.shift();
    if (seenFiles.has(file)) continue;
    seenFiles.add(file);
    const text = readText(file);
    for (const m of text.matchAll(ENV_REF)) names.add(m[1] || m[2]);
    for (const m of text.matchAll(IMPORT_RE)) {
      const resolved = resolveImport(path.dirname(file), m[2]);
      if (resolved) queue.push(resolved);
    }
  }
  return [...names].sort();
}

const kindOf = (name) => {
  const u = name.toUpperCase();
  if (/^(GITHUB_)?(ORGANISATION|ORGANIZATION|ORG|OWNER)$/.test(u)) return 'owner';
  if (/^(GITHUB_)?(REPO(SITORY)?|PROJECT_NAME)$/.test(u)) return 'repo';
  if (/^(GITHUB_)?USER(NAME)?$/.test(u)) return 'user';
  if (/^(BASE_)?URL$|^SITE_URL$|^HOMEPAGE_URL$/.test(u)) return 'url';
  return null;
};

function templateRepoMeta(choice) {
  if (!choice || choice === 'default' || choice.path) return null;
  const slug = typeof choice.repo === 'string' ? choice.repo.replace(/^https?:\/\/github\.com\//i, '').replace(/\.git$/i, '') : null;
  if (slug && /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(slug)) {
    const [owner, repo] = slug.split('/');
    return { owner, repo };
  }
  return null;
}

function pkgRepo(pkg) {
  const r = pkg?.repository;
  if (!r) return null;
  if (typeof r === 'string') {
    const m = r.match(/github\.com[/:]([^/]+)\/([^/.]+)/i) || r.match(/^([^/]+)\/([^/]+)$/);
    return m ? { owner: m[1], repo: m[2].replace(/\.git$/, '') } : null;
  }
  if (typeof r === 'object' && r.url) return pkgRepo({ repository: r.url });
  return null;
}

function gatherContext({ ws, config, settings, templateDir, choice, run }) {
  const remoteR = run('git', ['-C', ws, 'config', '--get', 'remote.origin.url']);
  const remote = remoteR.status === 0 ? remoteR.stdout.trim() : '';
  const origin = parseRemote(remote);
  const githubOrigin = origin?.host === 'github.com' ? origin : null;
  let ghUser = null;
  const userR = run('gh', ['api', 'user', '--jq', '.login']);
  if (userR.status === 0) ghUser = userR.stdout.trim() || null;
  let ghView = null;
  const viewR = run('gh', ['repo', 'view', '--json', 'owner,name,url']);
  if (viewR.status === 0) {
    try { ghView = JSON.parse(viewR.stdout); } catch { /* */ }
  }
  let pkg = null;
  try { pkg = JSON.parse(readText(path.join(templateDir, 'package.json'))); } catch { /* */ }
  return {
    origin: githubOrigin,
    ghUser,
    ghView,
    pkg,
    pkgRepo: pkgRepo(pkg),
    templateRepo: templateRepoMeta(choice),
    team: config.team,
    workspace: config.workspace,
    settings,
  };
}

function inferOne(name, ctx) {
  const kind = kindOf(name);
  if (kind === 'owner') {
    if (ctx.origin?.owner) return { value: ctx.origin.owner, source: 'git remote origin (owner)', confidence: 'high' };
    if (ctx.ghView?.owner?.login) return { value: ctx.ghView.owner.login, source: 'gh repo view (owner)', confidence: 'high' };
    if (ctx.templateRepo?.owner) return { value: ctx.templateRepo.owner, source: 'template repository', confidence: 'medium' };
    if (ctx.pkgRepo?.owner) return { value: ctx.pkgRepo.owner, source: 'template package.json repository', confidence: 'medium' };
  }
  if (kind === 'repo') {
    if (ctx.origin?.name) return { value: ctx.origin.name, source: 'git remote origin (repository)', confidence: 'high' };
    if (ctx.ghView?.name) return { value: ctx.ghView.name, source: 'gh repo view (name)', confidence: 'high' };
    if (ctx.templateRepo?.repo) return { value: ctx.templateRepo.repo, source: 'template repository', confidence: 'medium' };
    if (ctx.pkgRepo?.repo) return { value: ctx.pkgRepo.repo, source: 'template package.json repository', confidence: 'medium' };
    if (ctx.pkg?.name) return { value: ctx.pkg.name, source: 'template package.json name', confidence: 'low' };
  }
  if (kind === 'user') {
    if (ctx.ghUser) return { value: ctx.ghUser, source: 'gh api user', confidence: 'medium' };
    if (ctx.origin?.owner) return { value: ctx.origin.owner, source: 'git remote origin (owner)', confidence: 'medium' };
  }
  if (kind === 'url') {
    if (ctx.settings?.url) {
      const base = `${ctx.settings.url}${ctx.settings.baseUrl === '/' ? '' : ctx.settings.baseUrl.replace(/\/$/, '')}`;
      return { value: base || ctx.settings.url, source: 'aik site settings (preview)', confidence: 'high' };
    }
    if (ctx.ghView?.url) return { value: ctx.ghView.url, source: 'gh repo view (url)', confidence: 'medium' };
  }
  if (ctx.team && /^TEAM$/i.test(name)) return { value: ctx.team, source: 'aik.config.yaml team', confidence: 'medium' };
  if (ctx.workspace && /^WORKSPACE(_NAME)?$/i.test(name)) return { value: ctx.workspace, source: 'aik.config.yaml workspace', confidence: 'medium' };
  return null;
}

/**
 * Resolve env vars the template reads at build time. Returns { ok, env, lines, pending }.
 * pending entries: { name, suggested, source, confidence }.
 */
export function resolveTemplateEnv({
  workdir, ws, config, entry, settings, templateDir, choice, run, hostEnv = process.env,
}) {
  const needed = scanTemplateEnvRefs(workdir);
  const configured = entry?.env && typeof entry.env === 'object' ? entry.env : {};
  const ctx = gatherContext({ ws, config, settings, templateDir, choice, run });
  const env = {};
  const lines = [];
  const pending = [];

  for (const name of needed) {
    if (hostEnv[name] !== undefined && hostEnv[name] !== '') {
      env[name] = String(hostEnv[name]);
      lines.push(`${name}=${env[name]} (environment)`);
      continue;
    }
    if (configured[name] !== undefined && configured[name] !== '') {
      env[name] = String(configured[name]);
      lines.push(`${name}=${env[name]} (aik.config.yaml publish.site.env)`);
      continue;
    }
    const guess = inferOne(name, ctx);
    if (!guess?.value) {
      pending.push({ name, suggested: '', source: 'unknown', confidence: 'none' });
      continue;
    }
    if (guess.confidence === 'low') {
      pending.push({ name, suggested: guess.value, source: guess.source, confidence: 'low' });
      continue;
    }
    env[name] = guess.value;
    lines.push(`${name}=${env[name]} (${guess.source})`);
  }

  return { ok: pending.length === 0, env, lines, pending, needed };
}

export function templateEnvJsonPayload({ pending, needed }) {
  return {
    reason: 'site-template-env',
    exit: EXIT_SITE_TEMPLATE_ENV,
    needed,
    unresolved: pending,
  };
}

/** Merge answers into publish.site.env in aik.config.yaml. */
export function recordSiteEnv(ws, answers) {
  const file = path.join(ws, 'aik.config.yaml');
  const before = fs.readFileSync(file, 'utf8');
  const publish = (readYamlFile(file).publish ?? []).filter(Boolean).map((e) => ({ ...e }));
  let entry = publish.find((e) => e.target === 'site');
  if (!entry) { entry = { target: 'site' }; publish.push(entry); }
  entry.env = { ...(entry.env ?? {}), ...answers };
  fs.writeFileSync(file, replaceTopLevelBlock(before, 'publish', stringify({ publish })));
  try { loadConfig(ws); } catch (e) { fs.writeFileSync(file, before); throw new Error(`recording site env would leave aik.config.yaml invalid: ${e.message}`); }
}