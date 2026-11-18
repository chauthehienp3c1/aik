// Scan team skill/tool/adapter repos for capabilities; write .aik/discover/ (git-ignored).
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { safeJoin, writeFileEnsured } from './fs-safe.mjs';
import { stringify } from './yaml-lite.mjs';
import { readProvides, CAPABILITIES, envName } from './adapters.mjs';
import { hint } from './cli-hint.mjs';

const SKILL_DIRS = ['adapters', '.cursor/skills', 'skills'];

function readMcp(file) {
  try {
    const j = JSON.parse(fs.readFileSync(file, 'utf8'));
    return j?.mcpServers && typeof j.mcpServers === 'object' ? Object.keys(j.mcpServers) : [];
  } catch { return []; }
}

function scanRepo(root) {
  const hits = [];
  for (const dir of SKILL_DIRS) {
    const base = path.join(root, dir);
    let names = [];
    try { names = fs.readdirSync(base); } catch { continue; }
    for (const name of names) {
      const skill = path.join(base, name, 'SKILL.md');
      if (!fs.existsSync(skill)) continue;
      const provides = readProvides(fs.readFileSync(skill, 'utf8'));
      if (!provides.length) continue;
      hits.push({ kind: 'skill', name, path: `${dir}/${name}`, provides, where: root });
    }
  }
  for (const rel of ['.cursor/mcp.json', 'mcp.json']) {
    const f = path.join(root, rel);
    for (const name of readMcp(f)) hits.push({ kind: 'mcp', name, server: name, provides: [], where: root });
  }
  return hits;
}

const CAP_KEYS = {
  'docs.fetch': 'confluence',
  'docs.search': 'confluence',
  'files.fetch': 'onedrive',
  'transcripts.get': 'transcript',
  'tickets.get': 'rally',
  'code.prs': 'github-pr',
  'site.publish': 'publish-site',
};
const PUBLISH_SITE_SKILL_NAME = /github[-_]?pages|publish[-_]?site/i;

/** Map hits to suggested `aik adapters set` lines. */
export function suggestionsFromHits(hits) {
  const out = [];
  const seen = new Set();
  const push = (row) => {
    const id = `${row.key}|${row.value}|${row.path ?? ''}`;
    if (seen.has(id)) return;
    seen.add(id);
    out.push(row);
  };
  for (const h of hits) {
    const caps = h.provides?.length ? h.provides : CAPABILITIES;
    for (const cap of caps) {
      const key = CAP_KEYS[cap];
      if (!key) continue;
      const val = h.kind === 'skill' ? `skill:${h.name}` : `mcp:${h.name}`;
      push({ key, capability: cap, value: val, path: h.path, repo: h.where, command: hint('adapters', `set ${key} ${val}${h.path ? ` --path ${h.path}` : ''}`) });
    }
    if (h.kind === 'skill' && PUBLISH_SITE_SKILL_NAME.test(h.name) && !(h.provides ?? []).includes('site.publish')) {
      const val = `skill:${h.name}`;
      push({
        key: 'publish-site',
        capability: 'site.publish',
        value: val,
        path: h.path,
        repo: h.where,
        command: hint('adapters', `set publish-site ${val}${h.path ? ` --path ${h.path}` : ''}  # add provides: [site.publish] to SKILL.md frontmatter`),
      });
    }
  }
  return out;
}

export function discoverRepos(repoRoots) {
  const all = [];
  for (const root of repoRoots) {
    if (!root || !fs.existsSync(root)) continue;
    all.push(...scanRepo(path.resolve(root)).map((h) => ({ ...h, where: root })));
  }
  return suggestionsFromHits(all);
}

export function writeDiscover(ws, suggestions, { scanned = [] } = {}) {
  const dir = safeJoin(ws, '.aik', 'discover');
  fs.mkdirSync(dir, { recursive: true });
  const body = { scanned, suggestions, written: new Date().toISOString().slice(0, 10) };
  writeFileEnsured(path.join(dir, 'suggestions.yaml'), stringify(body));
  return body;
}

export function renderDiscoverReport(suggestions) {
  if (!suggestions.length) return 'No adapter skills or MCP servers found in the scanned repos.';
  const L = ['Suggested adapter commands (nothing changes unless you run them):'];
  for (const s of suggestions) L.push(`  ${s.command}`);
  return L.join('\n');
}

/** Copy a discovered skill folder into workspace adapters/<name>/ */
export function applyDiscoverSkill(ws, suggestion) {
  const src = path.join(suggestion.repo, suggestion.path);
  const dest = safeJoin(ws, 'adapters', suggestion.name ?? path.basename(suggestion.path));
  fs.mkdirSync(dest, { recursive: true });
  for (const f of fs.readdirSync(src)) {
    fs.copyFileSync(path.join(src, f), path.join(dest, f));
  }
  return dest.replace(ws + path.sep, '').replace(/\\/g, '/');
}