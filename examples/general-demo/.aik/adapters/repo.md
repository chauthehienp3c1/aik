# Adapter: repo

**Status:** implemented. **How:** script, `scripts/adapters/repo.mjs`. **Relies on:** `git`.

A code repository is referenced by remote URL and commit; it is never copied into the workspace. The agent reads the code in place from your local clone.

```bash
node scripts/ingest.mjs repo ../app-repo --id app-repo                  # from a local clone
node scripts/ingest.mjs repo --url https://github.com/acme/app-repo.git --id app-repo   # reference only
```

What it records:

- **Manifest**: `location` (the `origin` URL with any credentials stripped, or `--url`), `commit` (HEAD), `fetched`, trust tier `code`.
- **Machine-local** (`.aik/local.yaml`, git-ignored): where your clone is. It differs per machine, so it does not belong in the committed manifest. `check-stale` uses it to see which files changed.
- **Normalized file**: an orientation snapshot: top-level layout, file types, the most-changed files over 90 days, the last 30 commits (hash, date and subject as written; author names are left out, because they are personal data). A starting point for the agent, not a substitute for reading code.

Limits: it summarises the repository that contains the given path (the whole repo, not a subfolder); uncommitted changes are noted but not recorded (the commit is HEAD); reference-only entries (`--url` without a path) have no snapshot and `check-stale` cannot give confirmed answers for them.
