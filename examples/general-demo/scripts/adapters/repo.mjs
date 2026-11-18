// Adapter: code repository -> a short orientation snapshot (NOT a copy of the code).
// The repo is referenced by remote URL and commit; the agent reads the code in place.
// Script; relies on `git`. Run against a local clone, or with --url for a reference-only entry.
import fs from 'node:fs';
import path from 'node:path';
import { git, stripCredentials } from '../lib/git.mjs';
import { sha256 } from '../lib/fs-safe.mjs';

const URL_RE = /^(https:\/\/|ssh:\/\/|git@)[^\s]+$/;

function top(counts, n) {
  return [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, n);
}

export async function ingest({ input, url, commit }) {
  if (url && (!URL_RE.test(url) || url.startsWith('-'))) throw new Error('--url must be an https://, ssh:// or git@ URL');
  if (commit && !/^[0-9a-f]{7,64}$/.test(commit)) throw new Error('--commit must be a hex commit hash');

  // reference-only: no local clone
  if (!input) {
    if (!url) throw new Error('repo adapter needs a local clone path, or --url <remote> for a reference-only entry');
    let head = commit;
    if (!head) {
      const out = git(['ls-remote', '--exit-code', '--', url, 'HEAD'], { env: { GIT_ALLOW_PROTOCOL: 'https:ssh' }, timeout: 60000 });
      head = out.split(/\s/)[0];
    }
    const location = stripCredentials(url);
    const md = `# Repository reference: ${location}\n\nReference only: no local clone was registered, so no code layout is summarised here.\nRegister a clone with \`--path <clone>\` to get an orientation snapshot and to let check-stale see which files changed.\n\n- Remote: ${location}\n- Commit: ${head}\n`;
    return { markdown: md, metadata: { location, commit: head, contentHash: sha256(head) }, notes: ['reference-only entry (no local clone)'] };
  }

  const abs = path.resolve(input);
  if (!fs.statSync(abs).isDirectory()) throw new Error(`${abs} is not a directory`);
  let root;
  try { root = git(['-C', abs, 'rev-parse', '--show-toplevel']).trim(); } catch { throw new Error(`${abs} is not inside a git repository`); }
  const head = git(['-C', root, 'rev-parse', 'HEAD']).trim();
  const branch = git(['-C', root, 'rev-parse', '--abbrev-ref', 'HEAD']).trim();
  let remote = null;
  try { remote = stripCredentials(git(['-C', root, 'remote', 'get-url', 'origin']).trim()); } catch { /* no origin */ }
  const location = url ? stripCredentials(url) : remote ?? `(local only) ${path.basename(root)}`;
  const notes = [];
  if (fs.realpathSync(root) !== fs.realpathSync(abs)) notes.push(`${abs} is inside the repository rooted at ${root}; the whole repository was summarised`);
  if (git(['-C', root, 'status', '--porcelain']).trim()) notes.push('the working tree has uncommitted changes; the recorded commit is HEAD, not the working tree');
  if (!remote && !url) notes.push('no "origin" remote: teammates cannot find this repo from the manifest; pass --url');

  const tracked = git(['-C', root, 'ls-files']).split('\n').filter(Boolean);
  const exts = new Map();
  for (const f of tracked) {
    const e = path.extname(f).toLowerCase() || '(none)';
    exts.set(e, (exts.get(e) ?? 0) + 1);
  }
  const topLevel = git(['-C', root, 'ls-tree', '--name-only', 'HEAD']).split('\n').filter(Boolean).slice(0, 60);
  const log = git(['-C', root, 'log', '-n', '30', '--format=%h\t%as\t%s']).split('\n').filter(Boolean);
  const churn = new Map();
  const since = git(['-C', root, 'log', '--since=90.days.ago', '--name-only', '--format=']).split('\n').filter(Boolean);
  for (const f of since) churn.set(f, (churn.get(f) ?? 0) + 1);

  const md = [
    `# Repository snapshot: ${location}`,
    '',
    '> An orientation snapshot taken at the commit below. It is not a copy of the code: read the code in place. Commit subjects are kept as written; author names are left out (personal data).',
    '',
    `- Remote: ${remote ?? '(none)'}`,
    `- Branch: ${branch}`,
    `- Commit: ${head}`,
    `- Tracked files: ${tracked.length}`,
    '',
    '## Top level',
    '',
    topLevel.map((f) => `- ${f}`).join('\n'),
    '',
    '## File types (tracked files)',
    '',
    top(exts, 10).map(([e, c]) => `- ${e}: ${c}`).join('\n'),
    '',
    '## Most-changed files, last 90 days',
    '',
    top(churn, 15).map(([f, c]) => `- ${f}: ${c} commit(s)`).join('\n') || '_No commits in the last 90 days._',
    '',
    '## Recent commits (newest first)',
    '',
    log.map((l) => { const [h, d, ...s] = l.split('\t'); return `- ${h} ${d}: ${s.join('\t')}`; }).join('\n'),
    '',
  ].join('\n');
  return {
    markdown: md,
    metadata: { location, commit: head, contentHash: sha256(`${head}\n${md}`), localPath: root },
    notes,
  };
}
