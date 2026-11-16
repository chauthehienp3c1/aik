# Adapter: github-pr

**Status:** implemented. **How:** script, `scripts/adapters/github-pr.mjs`. **Relies on:** the GitHub CLI `gh`, logged in (`gh auth login`) with read access to the repository. The token stays inside `gh`; this tool never reads or stores it.

```bash
node scripts/ingest.mjs github-pr acme/app-repo --id app-repo-prs --limit 50 --state merged --since 2026-06-01
```

Runs `gh pr list --json ...` (read-only) and writes, per pull request: number, title, state, dates, author, labels, changed files (up to 25), description (clipped to 2000 characters), review bodies and comments (clipped, first 10 of each). Options: `--limit` 1-200 (default 30), `--state merged|open|closed|all` (default merged), `--since YYYY-MM-DD` (filters on last update).

Trust tier `history`: PRs show what changed, why, who reviewed and what is active now. They are not a substitute for reading the diff of a PR that matters, and they say little about code that predates the repo's PR habit.

`--since` keeps the pull requests updated on or after that date: the newest `--limit` are fetched with a plain `gh pr list` and filtered on their `updatedAt` here (GitHub's own search is not used: on some private repositories it returns nothing at all). When pull requests exist but none passes the filter, the report says so (`NOTHING MATCHED`), and when `gh` lists none it says that; `gh` failing is an error with its message.

Limits: clipped text, no inline review-thread detail, no diffs. If the limit is hit the adapter says older PRs were not fetched; run again with `--since` or a larger `--limit` under a different `--id` if you need them.

## Optional: through an MCP server

The `gh` script above is the default and needs no setup. A team can instead choose a provider that provides `code.prs`, for example the built-in GitHub MCP server after confirming it: see [Connecting sources automatically](README.md#connecting-sources-automatically-optional).
