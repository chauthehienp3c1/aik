// Resolve ingested code repos for learn.mjs: clone path from .aik/local.yaml, commit from manifest or HEAD.
import fs from 'node:fs';
import path from 'node:path';
import { loadManifest, loadLocal } from './workspace.mjs';
import { git } from './git.mjs';
import { hint } from './cli-hint.mjs';

export function listRepoSources(ws) {
  return loadManifest(ws).sources.filter((s) => s.type === 'repo');
}

export function repoSource(ws, id) {
  const src = listRepoSources(ws).find((s) => s.id === id);
  if (!src) return { error: 'unknown', id };
  const norm = src.normalized ?? `sources/normalized/${id}.md`;
  if (!fs.existsSync(path.join(ws, norm))) return { error: 'not-ingested', id, src };
  const root = loadLocal(ws).repo_paths?.[id];
  if (!root || !fs.existsSync(root)) return { error: 'no-clone', id, src };
  let commit = src.commit;
  try {
    commit = git(['rev-parse', '--short=7', 'HEAD'], { cwd: root }).trim();
  } catch {
    if (!commit) return { error: 'no-commit', id, src };
  }
  return { id, src, root: fs.realpathSync(root), commit, normalized: norm };
}

export function resolveScopeRepos(ws, ids) {
  const all = listRepoSources(ws).map((s) => s.id);
  const wanted = ids?.length ? ids : all;
  const out = [];
  let failed = false;
  for (const id of wanted) {
    const r = repoSource(ws, id);
    if (r.error) {
      failed = true;
      if (r.error === 'unknown') console.error(`error: no source "${id}" with type repo in sources/manifest.yaml; ${hint('ingest', `repo <url or clone path> --id ${id}`)}`);
      else console.error(`error: "${id}" is not ready for learn (register and ingest it first): ${hint('ingest', `repo <url or clone path> --id ${id}`)}`);
    } else out.push({ id: r.id, commit: r.commit, normalized: r.normalized });
  }
  return { repos: out, failed };
}

export function readRepoFile(root, rel) {
  const file = path.join(root, rel.replace(/\\/g, '/'));
  if (!file.startsWith(root) || rel.includes('..')) throw new Error(`invalid path ${rel}`);
  return fs.readFileSync(file, 'utf8').split('\n');
}