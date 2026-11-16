// Adapter: GitHub pull requests -> normalized Markdown. Script; relies on the GitHub CLI (`gh`),
// logged in with access to the repository. Reads PRs only; the token stays inside `gh`.
import { run } from '../lib/git.mjs';
import { sha256 } from '../lib/fs-safe.mjs';

const REPO_RE = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/;
const clip = (s, n) => {
  const t = (s ?? '').replace(/\r\n?/g, '\n').replace(/<!--[\s\S]*?-->/g, '').trim(); // PR templates carry HTML comments with no information
  return t.length > n ? `${t.slice(0, n)} ... [truncated]` : t;
};

export async function ingest({ input, limit = '30', state = 'merged', since }) {
  if (!input || !REPO_RE.test(input)) throw new Error('github-pr adapter needs owner/name: ingest.mjs github-pr owner/name --id <id> [--limit 30] [--state merged|open|closed|all] [--since YYYY-MM-DD]');
  const n = Number(limit);
  if (!Number.isInteger(n) || n < 1 || n > 200) throw new Error('--limit must be an integer from 1 to 200');
  if (!['merged', 'open', 'closed', 'all'].includes(state)) throw new Error('--state must be merged, open, closed or all');
  if (since && (!/^\d{4}-\d{2}-\d{2}$/.test(since) || Number.isNaN(Date.parse(`${since}T00:00:00Z`)))) throw new Error('--since must be a real date, YYYY-MM-DD');
  // --since is applied here, on each PR's updatedAt, and not by GitHub search (`gh pr list --search "updated:>="`): on the private
  // repositories where this was seen, any search at all returned an empty list while the plain list returned the pull requests.
  const args = [
    'pr', 'list', '--repo', input, '--state', state, '--limit', String(n),
    '--json', 'number,title,state,author,createdAt,updatedAt,mergedAt,url,labels,body,files,reviews,comments',
  ];
  let out;
  try {
    out = run('gh', args, { timeout: 180000 });
  } catch (e) {
    if (e.code === 'ENOENT') throw new Error('gh (GitHub CLI) is not installed: https://cli.github.com');
    throw e;
  }
  const fetched = JSON.parse(out);
  const from = since ? Date.parse(`${since}T00:00:00Z`) : null;
  const prs = from === null ? fetched : fetched.filter((pr) => Date.parse(pr.updatedAt ?? pr.mergedAt ?? pr.createdAt) >= from);
  const notes = [];
  if (!fetched.length) notes.push(`gh listed no ${state === 'all' ? '' : `${state} `}pull requests for ${input}: check the owner/name, and that the account \`gh\` is logged in with can see the repository`);
  else if (!prs.length) {
    const newest = fetched.map((pr) => pr.updatedAt ?? pr.mergedAt ?? pr.createdAt).sort().pop().slice(0, 10);
    notes.push(`NOTHING MATCHED: ${input} has ${fetched.length} ${state === 'all' ? '' : `${state} `}pull request(s), but none was updated on or after ${since} (the newest was updated ${newest}). This is the date filter, not a failed fetch: run again without --since, or with an earlier date`);
  }
  if (fetched.length === n) notes.push(`hit the --limit of ${n}; older PRs were not fetched${since ? ' (--since filters the ones that were)' : ''}`);
  const parts = [];
  for (const pr of prs) {
    const when = pr.mergedAt ? `merged ${pr.mergedAt.slice(0, 10)}` : `${pr.state.toLowerCase()}, opened ${pr.createdAt.slice(0, 10)}`;
    const labels = (pr.labels ?? []).map((l) => l.name).join(', ');
    parts.push(`## #${pr.number} ${pr.title.replace(/\n/g, ' ')}`);
    parts.push(`${when} by ${pr.author?.login ?? 'unknown'}${labels ? ` | labels: ${labels}` : ''} | ${pr.url}`);
    const files = pr.files ?? [];
    if (files.length) parts.push(`Files (${files.length}): ${files.slice(0, 25).map((f) => f.path).join(', ')}${files.length > 25 ? ', ...' : ''}`);
    if (pr.body?.trim()) parts.push(`**Description**\n\n${clip(pr.body, 2000)}`);
    const reviews = (pr.reviews ?? []).filter((r) => r.body?.trim());
    if (reviews.length) parts.push('**Reviews**\n\n' + reviews.slice(0, 10).map((r) => `- ${r.author?.login ?? 'unknown'} (${r.state}): ${clip(r.body, 500).replace(/\n/g, ' ')}`).join('\n'));
    const comments = pr.comments ?? [];
    if (comments.length) parts.push('**Comments**\n\n' + comments.slice(0, 10).map((c) => `- ${c.author?.login ?? 'unknown'}: ${clip(c.body, 300).replace(/\n/g, ' ')}`).join('\n'));
    parts.push('');
  }
  const markdown = parts.length ? parts.join('\n\n') : fetched.length ? `_No pull requests were updated on or after ${since}; ${fetched.length} fetched were older._` : '_No pull requests matched._';
  return {
    markdown,
    metadata: { location: `github.com/${input}`, contentHash: sha256(markdown), count: prs.length, fetched: fetched.length, state, since: since ?? null },
    notes,
  };
}
