---
name: aik-ingest
description: Registers new sources (one or several code repos given as paths or git URLs, Markdown, PDF, meeting transcript, GitHub pull requests) in the team knowledge-base workspace, normalizes it through the matching adapter, updates the manifest, and judges how reliable the source is by spot-checking it. Use when someone wants to add a source, import a document or transcript, connect a repo, or has an export from Confluence, OneDrive, SharePoint or Rally.
disable-model-invocation: true
---

# Aik ingest

**Standards:** When `standards_dir` is present in `aik resolve --json`, read `standards_dir/playbooks/knowledge-work/playbook.md` first; otherwise follow `AGENTS.md`.

A source is anything the knowledge base's claims can rest on. Ingesting does three things: converts it to Markdown the other skills can read
(`sources/normalized/<id>.md`), records it in `sources/manifest.yaml` (type, location, trust tier, commit or fetch date), and tells the team how far to
trust it. The other skills read **only** `sources/normalized/` and the code repositories themselves, so a source that is not ingested does not exist
as far as they are concerned.

`AGENTS.md` has the trust order. Remember why it matters here: a source's tier decides how its claims are treated, and an AI-generated or undated
document is a set of claims to check, however fluent.

**Wording:** call registered inputs **material** or **sources** in general-profile workspaces; say repository or service only **when profile is software** (default).

**Ingest is also what makes citations checkable.** Pages cite lines of `sources/normalized/<id>.md`, with a verbatim quote, and the manifest records a hash of that file at ingest (`normalized_hash`). `lint-kb` refuses a quote against a normalized file that no longer matches its hash, so
a source cannot be quietly edited to agree with a page. Never edit a normalized file by hand: fix the problem in the export and re-ingest. Re-ingesting changed content changes the hash, and pages that quoted the old text will fail lint until they are re-checked, which is the intended
way for a changed source to reach the pages built on it.

## Choose the adapter

| The thing you have | Adapter | How | Needs |
|---|---|---|---|
| A code repository (local clone, or just a remote URL) | `repo` | script | `git` |
| A Markdown file | `markdown` | script | nothing |
| A PDF | `pdf` | script | `pdftotext` (poppler) |
| A meeting transcript (`.vtt` or `.txt`) | `transcript` | script | nothing |
| Pull requests of a GitHub repo | `github-pr` | script | `gh`, logged in with access |
| A public HTTPS page | `url` | script | `ingest.fetch_urls: true` in `aik.config.yaml`; https only; export is still the default |
| Confluence, OneDrive/SharePoint, Rally | not implemented yet | - | export first (PDF or Markdown), then use `folder`, `markdown` or `pdf` |

Details, limits and the interim routes: `.aik/adapters/` (one short doc per adapter, including the three not yet implemented).
Check the tools with `node scripts/doctor.mjs` if you are unsure.

## If the team chose a provider

Manual is the default. Run `aik adapters` (or `node scripts/adapters.mjs`) before asking the person to export anything: if a source type shows a provider whose status is ok (a team skill, an MCP server or a command), use **that** to fetch, read-only, and save the raw result in `sources/exports/`; then continue with `folder` below as if the person had exported it. Never write to `kb/`, `sources/normalized/` or the manifest from a provider, never put a credential in a file, and never set up, switch or remove a provider yourself: if the status says TODO or needs attention, or a detected provider is not chosen, tell the person and let them run `aik adapters set`. `.aik/adapters/README.md` has the contract.

## A folder of mixed files

If the person has a pile of exports, put them in `sources/exports/` and run `node scripts/ingest.mjs folder` (or `... folder <path>`) instead of one command per file. It picks the adapter by file type and prints one line per file. **Read that report to the user**: it names every file it skipped and why (Word, slides, web pages, video and audio need converting first; a file that looks like it holds a credential is refused), and for each file what it could not tell. It never claims what it cannot know: a document is stored at trust `ai-or-undated` unless the person says people wrote them (`--trust human-docs`), and a transcript without a date in its file name gets the file's own date, which may only be the download date (`--date`, or rename the file). Ask the person about those two things for the files that matter, then continue with steps 4 to 7 below for the new sources. The per-kind "how do I get it out of Confluence, OneDrive, Teams, Zoom" steps are in `.aik/docs/sources.md`; point the person there instead of improvising them.

## Code repositories: one command for all of them

When the person gives code repositories (`/aik-ingest @pebble ~/code/api https://github.com/acme/web.git`, or a pasted list, one per line), they are **one** command, from the workspace root: every local clone path and every git URL (https, ssh, `git@host:org/name.git`) after `repo`, with no `--id`:

```bash
node scripts/ingest.mjs repo ~/code/pebble-api https://github.com/acme/pebble-web.git git@github.com:acme/ledger.git
```

Each repository gets the id of its name (`pebble-api`, `pebble-web`, `ledger`). A URL is cloned once into a folder under the aik home on this machine (never into the workspace; git never asks for a password: a repository that needs one fails with git's message), and the workspace records the remote in the manifest and the clone's path in the git-ignored `.aik/local.yaml`. It prints one line per repository and exits non-zero if any failed; a failure does not stop the others. **Read those lines to the person**: for a failed repository say why, and when the reason is an id clash (two repositories with the same name, or the id belongs to a different source) run that repository alone with `--id <another id>`. `--id` is only for one repository. A repository already in the manifest is refreshed to the clone's current commit: say so, because pages cite the snapshot, and the new commit changes it. If the person gave nothing, ask what to bring in, and for code ask for the paths or URLs of every repository the team's code lives in, in one list. Then do steps 4, 6 and 7 below for each new source (a repository has no reliability verdict, so skip step 5 for it).

## One writer at a time

Before you write, check whether another agent is working in this workspace: if a script refuses with "another aik command is writing to this workspace", stop and tell the person, do not retry in a loop (two writers overwrite each other's marks and findings). Reading (`ingest scan`, `status`, `lint-kb`) is always allowed.

## Do not widen what the person chose

Register only the repositories and documents the person named. If a source you ingest points at another repository you could register (a README that sends you to a sibling config repository), do not register it yourself: say which claims depend on it, ask once (one question card: register now, or leave for later), and register the ones they pick in a single `aik ingest repo` call. Until then those claims are "cannot verify: needs `<repo>`", never findings and never evidence for a reliability verdict.

## Steps

1. **Pick an id** (not for repositories, which are named by the command): lowercase letters, digits and hyphens (`app-repo`, `kitchen-sync-2026-09-03`). Pages cite sources by this id, so keep it stable.
2. **Run the adapter**, from the workspace root:
   ```bash
   node scripts/ingest.mjs repo ../app-repo ../app-web              # local clones or git URLs, ids from their names; referenced by URL/commit, never copied
   node scripts/ingest.mjs markdown sources/exports/design.md --id design-doc
   node scripts/ingest.mjs pdf sources/exports/spec.pdf --id requirements-spec
   node scripts/ingest.mjs transcript sources/exports/sync.vtt --id kitchen-sync --date 2026-09-03
   node scripts/ingest.mjs github-pr owner/name --id app-repo-prs --limit 50 --since 2026-06-01
   node scripts/ingest.mjs url https://example.com/design --id design-page   # only when ingest.fetch_urls is true
   ```
   Re-ingesting the same `--id` archives the previous normalized file under `sources/history/<id>/` when content changes; the manifest keeps `revisions`, `canonical_key`, and may record `aliases` / `supersedes` when the same content is registered under another id.
   Add `--ai-generated` if the document is machine-written or you cannot tell (it sets the trust tier to `ai-or-undated`), `--trust <tier>` to override the default,
   `--note "<text>"` for context. Re-running with the same id refreshes that source.
3. **Put raw files in `sources/exports/`** first when you can. That folder is git-ignored on purpose: Confluence, OneDrive and Rally exports often contain
   credentials, customer data or HR content, and only the manifest should be committed. If a file is outside `sources/exports/`, tell the user the manifest
   will record only its file name.
4. **Read what was produced.** Open `sources/normalized/<id>.md` and the new manifest entry. Check the adapter's notes it printed (truncated PRs, no text
   extracted from a scanned PDF, uncommitted changes in a repo). If the extraction is poor (garbled tables, empty text), say so and consider an alternative route
   (export to Markdown from the source tool). **Run `node scripts/ingest.mjs scan <id> ...`** (every source it just registered): it lists file:line and the kind of each secret-shaped string, e-mail address and phone number, never the value, and exits non-zero on a hit. It knows common shapes only, so also read the file for other personal data (names; a repository snapshot already leaves out commit author names). **A hit is reported to the person, who decides** what it is (a real secret, a colleague's address, a support line that belongs in the knowledge base): show them each file:line and kind, and never edit a normalized file yourself. If they say it must not be committed, they remove it from the raw export and you re-ingest (so the recorded hash matches), or the normalized file is not committed.
   Do not redact the normalized file in place: the lint will then report it as edited after ingest.

5. **Judge reliability by spot-checking** (skip for `repo`, which is the reference for the others):
   - Pick five to ten specific claims (file paths, service names, endpoints, config keys, command lines, dates) and look for them in the code.
   - Compare the source's date with how much the code it describes has changed since (`git log --since=<date> -- <path>`).
   - Verdict: **reliable** (claims check out), **mixed** (some right, some wrong), **stale** (describes an older system), **unverified** (not checked yet, or nothing checkable).
   - Record it: `node scripts/ingest.mjs mark <id> --reliability <verdict> --note "<what you checked and found>"`.
   - File a finding for each contradiction between this source and the code (or another source), each side cited with a citation from `node scripts/cite.mjs`, never a line number typed from memory: `node scripts/findings.mjs new ...` (`node scripts/findings.mjs list` first). Do not edit either side and do not decide which is right; a person closes the finding.
6. **Report** to the user: what was registered, the tier, the verdict with the evidence behind it, and anything that could not be read. **Per repo ingested**, when `sources/inventory/<id>.json` exists (or after `aik sync` on a newer engine): print item counts **by kind**, list any `truncated[]` warnings, and run the **inventory-backed ingest gap check** (step 7). If inventory files are missing because the workspace engine predates inventory, say: **run `aik update`, then `aik sync`, then re-run ingest report — inventories are not available on this engine version yet.** Never crash; never guess counts.
7. **Inventory-backed gap check** (each repo, read-only): list README (inventory `readme-heading` or root README path), ADR/decision paths (`adr` items), config directories (`config-key` / `env-*` clusters), and OpenAPI paths (`openapi` items) that **exist in inventory** but have **no** matching `sources/normalized/<id>.md` document ingested. For each, print the exact widen command the person could run (e.g. `node scripts/ingest.mjs markdown sources/exports/foo.md --id foo`) and stop — **do not ingest** without their yes.
8. Run `node scripts/lint-kb.mjs` so any page citing the source still resolves. Do not edit `CHANGELOG.md` for the source: ingest already added its `Added source <id> (<type>)` (or `Refreshed source ...`) line under `## Unreleased`, once.

## Notes on specific adapters

- **repo**: the normalized file is an orientation snapshot (layout, file types, recent commits, high-churn files), not a copy of the code. The manifest stores the remote URL and
  the commit; the path of your local clone goes in `.aik/local.yaml` (git-ignored) because it differs per machine. `check-stale` needs that clone to say which files changed.
  A URL is cloned for you under the aik home (`<aik home>/repos/<workspace>/<id>`); `aik sync` moves such a clone forward when it is clean (use `aik sync --no-pull` to record only). With `--url <remote>` and no path you get a reference-only entry (nothing cloned, no snapshot).
- **transcript**: a record of one discussion. Its facts about *why* and *who* are valuable; its claims about *what was built* need confirming against code, PRs or tickets.
  Speech-to-text mangles names, numbers and product terms, so tell the user which of those in the transcript look doubtful (a product name that matches nothing in the code, a figure that seems off) and confirm them elsewhere before any page states them. Pages cite a turn by its timestamp
  (`@00:12:31`) with a verbatim quote, so keep timestamps: ask for the `.vtt` export rather than a `.txt` where you can. Pass `--date` so the meeting date is recorded.
- **github-pr**: `--since` keeps what was updated on or after the date, out of the newest `--limit` pull requests. Read the notes it prints: `NOTHING MATCHED` means pull requests exist and the date filter dropped them (run again without `--since`), and "gh listed no pull requests" means check the name and that `gh` can see the repository; never report "no pull requests" from an empty source. Bodies and comments are clipped; this gives you what changed, why, and who reviewed. It does not replace reading the diff of a PR that matters.
- **pdf**: text layer only, no OCR. Tables and columns can come out jumbled.

## Not implemented yet

For Confluence, OneDrive/SharePoint and Rally, do not pretend: tell the user the adapter does not exist yet, and walk them through the interim route in
`.aik/adapters/<name>.md` (export to `sources/exports/`, then ingest as Markdown, PDF or CSV). Record in the `--note` where the content originally lived (for example
"exported from Confluence space PAY, page 'Checkout design', 2026-11-15") so it can be re-exported later.
