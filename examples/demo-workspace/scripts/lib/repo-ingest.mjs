// Ingest several code repositories in one command: `aik ingest repo <repo> [<repo> ...]`.
// Each <repo> is a local clone or a git URL (https, ssh, scp-style git@host:org/name.git, file://), freely mixed. The id is the repository's
// name unless there is exactly one repo and --id says otherwise. A URL is cloned into a machine-local folder under the aik home
// (<AIK_HOME>/repos/<workspace>/<id>, never inside the workspace); the manifest records the remote and .aik/local.yaml (git-ignored)
// the clone path, exactly as for a clone made by hand and registered with `ingest locate`. One repo failing does not stop the others.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { git, run, stripCredentials } from './git.mjs';
import { loadManifest, loadLocal, loadConfig } from './workspace.mjs';
import { NAME_RE } from './fs-safe.mjs';

const SCHEME_URL = /^(https:\/\/|ssh:\/\/|file:\/\/\/)[^\s]+$/;
const SCP_URL = /^[A-Za-z0-9._-]+@[A-Za-z0-9.-]+:[^\s]+$/;

/** True when `input` is a git URL (https, ssh, scp-style, file://) rather than a path on this machine. */
export function isRepoUrl(input, exists = fs.existsSync) {
  const s = String(input);
  if (s.startsWith('-')) return false;
  if (SCHEME_URL.test(s)) return true;
  return SCP_URL.test(s) && !exists(s);
}

/** The id a repository gets when none is given: its name (last path segment, `.git` stripped), lowercased, reduced to the id characters. */
export function repoIdFromInput(input) {
  let s = String(input).trim().replace(/[/\\]+$/, '');
  if (isRepoUrl(s, () => false)) s = s.replace(/^[a-z+]+:\/\//i, '').replace(/^[^/@]*@/, '').replace(/^[^/:]*:/, '');
  const last = s.split(/[/\\]/).filter(Boolean).pop() ?? '';
  const id = last.replace(/\.git$/i, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 63).replace(/-+$/, '');
  if (!NAME_RE.test(id)) throw new Error(`cannot make an id from "${input}"; run it singly with --id <id> (1-63 lowercase letters, digits or hyphens)`);
  return id;
}

/** host/path of a remote, lowercased and without `.git`, so the https and ssh forms of one repository compare equal. */
export function repoKey(remote) {
  if (!remote) return null;
  let s = stripCredentials(String(remote)).trim().replace(/\/+$/, '');
  s = s.replace(/^[a-z+]+:\/\//i, '').replace(/^[^/@]*@/, '').replace(/^([^/:]+):(?!\d+\/)/, '$1/').replace(/\.git$/i, '');
  return s.toLowerCase();
}

/** Where this machine keeps the clones aik makes: <AIK_HOME or ~/.aik>/repos/<workspace>/<id>. */
export function cloneDir(workspaceName, id, env = process.env) {
  const home = env.AIK_HOME ? path.resolve(env.AIK_HOME) : path.join(os.homedir(), '.aik');
  const ws = String(workspaceName).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'workspace';
  return path.join(home, 'repos', ws, id);
}

/** The input as it may be shown: a user name, password or token in a URL is never echoed. */
const shown = (input) => String(input).replace(/^(https:\/\/)[^/@\s]+@/i, '$1').replace(/^(ssh:\/\/)[^/@\s]*:[^/@\s]*@/i, '$1');

const firstLine = (e) => stripCredentials(String(e.message).split('\n')[0]).slice(0, 300);

/** `git clone` that can never prompt: no terminal prompt, no ssh question, no credentials written anywhere. */
function cloneUrl(url, dest) {
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  try {
    run('git', ['clone', '--quiet', '--', url, dest], {
      timeout: 600000,
      env: { GIT_ALLOW_PROTOCOL: 'https:ssh:file', GIT_SSH_COMMAND: process.env.GIT_SSH_COMMAND ?? 'ssh -o BatchMode=yes' },
    });
  } catch (e) {
    fs.rmSync(dest, { recursive: true, force: true });
    throw e;
  }
}

function originOf(root) {
  try { return stripCredentials(git(['-C', root, 'remote', 'get-url', 'origin']).trim()); } catch { return null; }
}

/**
 * Ingest every input. `ingestSource` is passed in (as folder-ingest does) to avoid a circular import.
 * Returns { rows: [{ input, id, status: 'ingested'|'refreshed'|'unchanged'|'failed', commit, clone, notes, message }], failed }.
 */
export async function ingestRepos(ws, inputs, { ingestSource, id: given, options = {}, env = process.env }) {
  if (given !== undefined && inputs.length !== 1) throw new Error('--id names one repository: with several, leave it out (each gets the repository\'s name) or run them one at a time with --id');
  const derived = inputs.map((input) => { try { return { input, id: given ?? repoIdFromInput(input) }; } catch (e) { return { input, error: e.message }; } });
  const count = new Map();
  for (const d of derived) if (d.id) count.set(d.id, (count.get(d.id) ?? 0) + 1);
  const wsName = String(loadConfig(ws, { check: false }).workspace ?? path.basename(ws));
  const rows = [];
  for (const d of derived) {
    const row = { input: shown(d.input), id: d.id };
    rows.push(row);
    try {
      if (d.error) throw new Error(d.error);
      if (count.get(d.id) > 1) throw new Error(`another repository in this command also gets the id "${d.id}"; run them one at a time with --id <id>`);
      const url = isRepoUrl(d.input);
      let root;
      let remote;
      if (url) {
        if (/^https:\/\/[^/@\s]+@/.test(d.input) || /^ssh:\/\/[^/@\s]*:[^/@\s]*@/.test(d.input)) throw new Error('the URL carries a user name, password or token; aik never stores one. Use a URL without it (git will use your own credential helper or ssh key)');
        remote = stripCredentials(d.input);
        root = cloneDir(wsName, d.id, env);
      } else {
        const abs = path.resolve(d.input);
        if (!fs.existsSync(abs) || !fs.statSync(abs).isDirectory()) throw new Error(`${abs} is not a folder`);
        try { root = git(['-C', abs, 'rev-parse', '--show-toplevel']).trim(); } catch { throw new Error(`${abs} is not inside a git repository`); }
        remote = originOf(root);
      }
      // the id may only be reused by the SAME repository (same remote, or the clone already registered for it); anything else is a different source
      const existing = loadManifest(ws).sources.find((s) => s.id === d.id);
      if (existing && given === undefined) {
        const same = existing.type === 'repo' && ((remote && repoKey(existing.location) === repoKey(remote)) || loadLocal(ws).repo_paths[d.id] === root);
        if (!same) throw new Error(`the id "${d.id}" is already used by a different source (${existing.type}, ${existing.location}); run this one singly with --id <other id>`);
      }
      if (url) {
        if (fs.existsSync(root)) {
          const there = originOf(root);
          if (!there || repoKey(there) !== repoKey(remote)) throw new Error(`${root} already holds a different repository (${there ?? 'no origin'}); run this one singly with --id <other id>`);
        } else {
          cloneUrl(d.input, root);
          row.cloned = true;
        }
        row.clone = root;
      }
      const { id: _drop, ...rest } = options;
      const r = await ingestSource(ws, 'repo', root, { ...rest, id: d.id });
      row.status = r.created ? 'ingested' : r.changed ? 'refreshed' : 'unchanged';
      row.commit = String(r.entry.commit ?? '').slice(0, 7);
      row.notes = r.notes;
    } catch (e) {
      row.status = 'failed';
      row.message = firstLine(e);
    }
  }
  return { rows, failed: rows.filter((r) => r.status === 'failed').length };
}

/** One line per repository, then a summary. */
export function renderRepoReport(rows) {
  const lines = [];
  for (const r of rows) {
    if (r.status === 'failed') { lines.push(`  ${r.input}: failed, ${r.message}`); continue; }
    const what = { ingested: `ingested as ${r.id}`, refreshed: `already registered as ${r.id}; refreshed`, unchanged: `already registered as ${r.id}; unchanged` }[r.status];
    lines.push(`  ${r.input}: ${what} at ${r.commit}${r.clone ? ` (${r.cloned ? 'cloned' : 'clone kept'} at ${r.clone})` : ''}`);
    for (const n of r.notes ?? []) lines.push(`      note: ${n}`);
  }
  const n = (s) => rows.filter((r) => r.status === s).length;
  lines.push(`${n('ingested')} ingested, ${n('refreshed') + n('unchanged')} already registered, ${n('failed')} failed.`);
  return lines.join('\n');
}
