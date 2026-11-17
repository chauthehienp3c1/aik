// Turn footnote citation locators into links when the manifest carries a recognised remote (code) or public URL (documents).
import fs from 'node:fs';
import { parseCitation, citationLocatorFromTail } from './citations.mjs';
import { parseRemote } from './own.mjs';
import { stripCredentials, git } from './git.mjs';

const HOST_KIND = {
  'github.com': 'github',
  'www.github.com': 'github',
  'bitbucket.org': 'bitbucket',
  'www.bitbucket.org': 'bitbucket',
};

const COMMIT_RE = /^[0-9a-f]{7,40}$/i;

function hostKind(host, gitlabHosts = []) {
  const h = String(host ?? '').toLowerCase();
  if (HOST_KIND[h]) return HOST_KIND[h];
  if (h === 'gitlab.com' || h.endsWith('.gitlab.com')) return 'gitlab';
  if (gitlabHosts.map((x) => String(x).toLowerCase()).includes(h)) return 'gitlab';
  return null;
}

/** Percent-encode each path segment; parentheses encoded in URLs. */
export function encodeRepoPath(repoPath) {
  return String(repoPath ?? '')
    .split('/')
    .map((seg) => encodeURIComponent(seg).replace(/\(/g, '%28').replace(/\)/g, '%29'))
    .join('/');
}

/** GitLab project path may include nested groups; parseRemote only keeps two segments. */
function gitLabProjectFromRemote(raw, gitlabHosts) {
  const s = stripCredentials(String(raw ?? '').trim());
  let m = /^git@([^:\s/]+):(.+?)(?:\.git)?\/?$/i.exec(s);
  if (m && hostKind(m[1], gitlabHosts) === 'gitlab') return { host: m[1].toLowerCase(), projectPath: m[2] };
  m = /^(?:https?|ssh|git):\/\/(?:[^@/\s]+@)?([^/:\s]+)(?::\d+)?\/(.+?)(?:\.git)?\/?$/i.exec(s);
  if (m && hostKind(m[1], gitlabHosts) === 'gitlab') return { host: m[1].toLowerCase(), projectPath: m[2] };
  const pr = parseRemote(s);
  if (pr && hostKind(pr.host, gitlabHosts) === 'gitlab' && pr.owner && pr.name) {
    return { host: pr.host, projectPath: `${pr.owner}/${pr.name}` };
  }
  return null;
}

/**
 * HTTPS repo root without credentials, or null when the location is missing or not a recognised git host.
 * Nested GitLab groups use the full project path when it can be parsed from the remote URL.
 */
export function repoWebBase(location, { gitlabHosts = [] } = {}) {
  const s = stripCredentials(String(location ?? '').trim());
  const gl = gitLabProjectFromRemote(s, gitlabHosts);
  if (gl) return `https://${gl.host}/${gl.projectPath}`;
  const r = parseRemote(s);
  if (!r || !hostKind(r.host, gitlabHosts)) return null;
  const kind = hostKind(r.host, gitlabHosts);
  if (kind === 'bitbucket') return `https://bitbucket.org/${r.owner}/${r.name}`;
  return `https://github.com/${r.owner}/${r.name}`;
}

function isRemoteString(loc) {
  const s = String(loc ?? '').trim();
  return /^https?:\/\//i.test(s) || /^git@/i.test(s) || /^github\.com\//i.test(s);
}

/** Manifest location or, for a local path, origin from the registered clone (no network). */
export function resolveRepoLocation(src, local) {
  const loc = src?.location;
  if (typeof loc !== 'string' || !loc.trim()) return null;
  const trimmed = stripCredentials(loc.trim());
  if (repoWebBase(trimmed)) return trimmed;
  if (isRemoteString(trimmed)) return null;
  const root = local?.repo_paths?.[src.id];
  if (!root || !fs.existsSync(root)) return null;
  try {
    const origin = stripCredentials(git(['-C', root, 'remote', 'get-url', 'origin']).trim());
    return repoWebBase(origin) ? origin : null;
  } catch {
    return null;
  }
}

export function validCodeCitationCommit(commit) {
  return typeof commit === 'string' && COMMIT_RE.test(commit);
}

export function validCodeCitationLines(start, end) {
  const a = Number(start);
  const b = Number(end ?? start);
  return Number.isInteger(a) && Number.isInteger(b) && a > 0 && b >= a;
}

function repoKind(location, gitlabHosts = []) {
  const s = stripCredentials(String(location ?? '').trim());
  if (gitLabProjectFromRemote(s, gitlabHosts)) return 'gitlab';
  const r = parseRemote(s);
  if (!r) return null;
  return hostKind(r.host, gitlabHosts);
}

/** Blob URL for a code citation at repo@commit, or null. */
export function codeCitationUrl(location, commit, filePath, start, end, opts = {}) {
  if (!validCodeCitationCommit(commit) || !validCodeCitationLines(start, end) || !filePath) return null;
  const gitlabHosts = opts.gitlabHosts ?? [];
  const base = repoWebBase(location, { gitlabHosts });
  if (!base) return null;
  const kind = repoKind(location, gitlabHosts);
  const enc = encodeRepoPath(filePath.replace(/^\//, ''));
  const a = Number(start);
  const b = Number(end ?? start);
  if (kind === 'github') return `${base}/blob/${commit}/${enc}${a === b ? `#L${a}` : `#L${a}-L${b}`}`;
  if (kind === 'gitlab') return `${base}/-/blob/${commit}/${enc}${a === b ? `#L${a}` : `#L${a}-${b}`}`;
  if (kind === 'bitbucket') return `${base}/src/${commit}/${enc}${a === b ? `#lines-${a}` : `#lines-${a}:${b}`}`;
  return null;
}

function documentPublicUrl(src) {
  const u = src?.source_url ?? (typeof src?.location === 'string' && /^https:\/\//i.test(src.location.trim()) ? src.location.trim() : null);
  if (!u || !/^https:\/\//i.test(u)) return null;
  try {
    const p = new URL(u);
    if (p.username || p.password) return null;
    return u;
  } catch {
    return null;
  }
}

function escapeMdLinkText(text) {
  return String(text).replace(/\\/g, '\\\\').replace(/\[/g, '\\[').replace(/\]/g, '\\]');
}

function linkifyCitationLine(line, byId, ctx) {
  if (!ctx.enabled) return line;
  const m = /^\[\^([^\]]+)\]:\s+(.+)$/.exec(line);
  if (!m) return line;
  const [, label, rest] = m;
  const parsed = parseCitation(rest.trim());
  if (parsed.error || !parsed.cit) return line;
  const { cit } = parsed;
  const locText = citationLocatorFromTail(rest);
  if (!locText) return line;
  let url = null;
  const linkOpts = { gitlabHosts: ctx.gitlabHosts ?? [] };
  if (cit.kind === 'code' && cit.commit) {
    const src = byId.get(cit.source);
    if (src?.type === 'repo') {
      const remote = resolveRepoLocation(src, ctx.local);
      if (remote) {
        url = codeCitationUrl(remote, cit.commit, cit.path, cit.start, cit.end, linkOpts);
      }
    }
  } else if (cit.kind === 'lines' && !cit.commit) {
    const src = byId.get(cit.source);
    if (!src || src.type === 'repo') return line;
    const pub = documentPublicUrl(src);
    if (pub && validCodeCitationLines(cit.start, cit.end)) {
      url = pub;
    }
  }
  if (!url) return line;
  if (/[[\]]/.test(locText) && locText !== escapeMdLinkText(locText)) return line;
  const idx = rest.indexOf(locText);
  if (idx < 0) return line;
  const mdText = escapeMdLinkText(locText);
  const newRest = `${rest.slice(0, idx)}[${mdText}](${url})${rest.slice(idx + locText.length)}`;
  return `[^${label}]: ${newRest}`;
}

/** Apply clickable locators to footnote definition lines only; citation wording is preserved in the link text. */
export function linkifyFootnotes(body, manifest, { enabled = true, local = null, gitlabHosts = [] } = {}) {
  if (!enabled || !manifest?.sources?.length) return body;
  const byId = new Map(manifest.sources.map((s) => [s.id, s]));
  const ctx = { enabled, local, gitlabHosts };
  return body.split('\n').map((line) => linkifyCitationLine(line, byId, ctx)).join('\n');
}