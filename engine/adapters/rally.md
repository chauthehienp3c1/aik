# Adapter: rally

**Status: NOT IMPLEMENTED in this engine version.** There is no script and `scripts/ingest.mjs rally ...` exits with an error saying so.

## Interim route

1. In Rally, export the stories/defects you need (the grid view's *Export* gives CSV). Include ID, name, state, owner, iteration/release, description and last-modified date.
2. Save the CSV in `sources/exports/` (git-ignored; tickets can contain customer data and names).
3. Convert it to a Markdown table (one row per work item, keep the ID so claims can cite it) and ingest it: `node scripts/ingest.mjs markdown sources/exports/rally-stories.md --id rally-stories --trust tickets --note "exported from Rally project <name>, <date>"`.
4. Read the result for personal data before committing.

Tickets are trust tier 3: good for what was *intended* and *planned*, not proof of what was built. Cross-check against code and PRs.

## What a real adapter would do (not built)

Query the Rally WSAPI with an API key held outside the workspace, normalise work items, and record the query and last-modified timestamps in the manifest. Until then, re-export manually when the source changes.

## Optional: your own provider

Atlas ships no live Rally connector. The default is the manual route above. A team that wants one writes its own skill in `adapters/<name>/` (its `SKILL.md` says `provides: tickets.get`), then runs `atlas adapters set rally skill:<name>` and opens a pull request; until then `atlas adapters set rally own` keeps a reminder visible. See [Connecting sources automatically](README.md#connecting-sources-automatically-optional).
