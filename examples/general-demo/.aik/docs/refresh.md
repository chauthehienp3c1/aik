# Refresh the knowledge base

Four steps. Run them on a machine that has the team's code clones.

1. **Sync**

   ```bash
   aik sync
   ```

   It brings each source up to date where it can, then lists the pages that leaves out of date.
2. **Export again** each source it says it could not refresh (Confluence, OneDrive, a recording). Save it in `sources/exports/` under the same name, then:

   ```bash
   aik ingest folder
   ```

   Then run step 1 again.
3. **Re-check the pages.** In Cursor chat (not the terminal):

   ```text
   /aik-refresh
   ```

   It re-checks the pages listed, and only those.
4. **Open a pull request** for a teammate to review.

If step 1 ends with "Nothing to refresh", stop there.

## What step 1 does

| Source | What `sync-sources` does on its own |
|---|---|
| Code repo | Runs `git fetch` and `git pull --ff-only` on each registered clone when the working tree is clean, you are on a branch with an upstream, and you have no unpushed or diverging commits. Otherwise it warns, skips that repo, and does not refresh its snapshot. Pass `--no-pull` to only record each clone's current commit (old behaviour). `--pull` is accepted but is the default. |
| Pull requests | Fetches them again with the same settings as before (needs `gh`; read-only). |
| An exported file (Markdown, PDF, transcript) | Re-ingests it if the saved file changed. |
| URL source (`ingest.fetch_urls: true`) | Re-fetches the same `https://` URL (refused if credentials appear in the URL or the body matches secret patterns). |
| Confluence, OneDrive, a recording | **Cannot.** It tells you which to export again, and what you noted about where it came from. |

With the default, it may fast-forward your clones when they are clean. It never merges, rebase, or run a non-fast-forward pull. Use `--no-pull` if you only want to record commits without touching the clone.

Then it prints the freshness report and one line such as "2 of 9 filled-in pages need re-checking". Only pages that cite a source that changed (or have not been checked for `refresh.max_age_days`) are listed. The rest are not touched. For documents and URL sources, **stale** compares the page's `verified_at.date` to the latest of the source's `modified`, `last_checked`, and `fetched` dates in `sources/manifest.yaml`.

## The weekly check

A GitHub workflow runs the same report each week and opens an issue when pages need attention. It cannot see new commits or re-exported documents, because the code is not checked out in CI, so a quiet issue does not prove nothing changed. The issue lists these same steps.

## When something looks wrong

- **A source changed and its reliability went back to `unverified`.** Intended: `/aik-ingest` spot-checks it again.
- **`lint-kb` now fails on a page.** The page quotes text from the old version of a source. `/aik-refresh` re-cites it; if the statement is no longer supported, it is removed or becomes a question.
- **"no clone of this repo on this machine".** `aik ingest locate <id> <path-to-clone>`.
- **A page you edited by hand.** Refresh re-checks it like any other page: citations decide, not who wrote it.
