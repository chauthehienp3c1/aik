# Add your sources

Pick what you have. Each kind is two or three lines.

> **Sensitive data.** Everything you ingest is committed to the team's workspace repository: check your company's policy first, and keep the workspace on your company's own git host.

## A folder of mixed files (the quick way)

1. **Put the files** in `sources/exports/` (git-ignored, never committed), or any folder.
2. **Import them:**

   ```bash
   aik ingest folder
   ```

   Or name a folder: `aik ingest folder <path>`.
3. **Read the report.** Each file says what happened and what it could not tell.
4. **Spot-check.** In Cursor chat (not the terminal):

   ```text
   /aik-ingest
   ```

   It checks the new sources against the code.

The command picks the adapter by file type: `.md` and text documents, `.pdf`, `.vtt` and `.txt` transcripts. It does not guess what matters:

- **Who wrote it.** A file does not say, so a document is stored at the lowest trust tier, `ai-or-undated`, and the report says so. If people wrote the documents, run `aik ingest folder --trust human-docs`. A document that says an AI wrote it stays `ai-or-undated` regardless.
- **When.** A meeting date is taken from the file name when it has one (`2026-11-10-sync.vtt`). Otherwise the file's own date is recorded and the report says it may be the download date; pass `--date YYYY-MM-DD` to fill the gap for transcripts, or rename the file.
- **A credential in the text.** The file is refused and nothing is written for it.
- **Anything else** (Word, slides, spreadsheets, web pages, archives, video, audio) is left alone with one line on how to get it into a form the tool reads.

Running it again is safe: unchanged files are reported as unchanged and nothing is rewritten.

## After any import

- **Scan for secrets and personal data.** `aik ingest scan` (or `aik ingest scan <id> ...`) reads the imported text and lists file:line and the kind of every secret-shaped string, **e-mail address** and **phone number**, never the value; it exits 1 on a hit. A hit is for a person to judge (a real secret, a colleague's address, a support line): remove what must not be committed from the raw export and import it again; never edit a normalized file. Phone numbers must have a plausible shape (a `+` country code, or grouped or parenthesised digits, 9 to 15 digits) and commit hashes, dates, versions, IP addresses with ports, UUIDs and long ids are skipped; mailboxes such as `noreply@`, `git@` in a git URL and `example.com` addresses are skipped; any other address is reported. `lint-kb` does not flag personal data: it runs on every pull request, and a team's pages may name an owner's address on purpose. The scan also knows only common shapes: read what came in.
- **The changelog.** Each new or refreshed source gets its line under `## Unreleased` in `CHANGELOG.md` (`Added source <id> (<type>)`, or `Refreshed source <id> (<type>) at <commit>`). Importing the same thing again adds nothing.

## Code repositories

One command takes all of them: each is a local clone or a git URL (https, ssh, or `git@host:org/name.git`), mixed freely.

1. **Import them**, in the terminal:

   ```bash
   aik ingest repo ~/code/pebble-api ~/code/pebble-web git@github.com:pebble/ledger.git
   ```

   Or in Cursor chat (not the terminal), with the paths or URLs after the command, or pasted one per line:

   ```text
   /aik-ingest ~/code/pebble-api https://github.com/pebble/pebble-web.git
   ```
2. **Read the lines.** One per repository: `ingested as <id> at <commit>`, or `failed` with the reason. A failure stops no other repository; the exit status is 1 if any failed.

How it works:

- **The id** is the repository's name, lowercased, with `.git` and any character an id cannot hold removed or turned into `-` (`Pebble_Web.git` is `pebble-web`). `--id <id>` is for exactly one repository.
- **A URL** is cloned once into `<aik home>/repos/<workspace>/<id>` (`~/.aik/repos/...`): never into the workspace, never with a password stored, and git never asks for one: a private repository your own git cannot reach fails with git's message. The manifest records the remote; `.aik/local.yaml` (git-ignored) records the clone, as it does for a clone you made yourself. `aik sync` moves such a clone forward when it is clean (same rules as any registered clone); `aik sync --no-pull` records the commit only.
- **A name already taken.** The same repository again (same remote, or the same clone) is refreshed to the clone's current commit, as ingesting a source again always was: pages cite that snapshot, so a new commit changes it. A different source with that name, or two repositories in one command with the same name, fail with a hint to run them one at a time with `--id`.
- **What the snapshot holds.** Layout, file types, the most-changed files of the last 90 days and the last 30 commits as hash, date and subject exactly as written. **Author names are left out**: they are personal data, and `AGENTS.md` keeps personal data out of the knowledge base. A subject can still hold a name or a ticket number someone typed, so read the snapshot before you commit it. Snapshots made by an earlier engine keep their author names until the repository is ingested or synced again.
- **Without cloning.** `aik ingest repo --url <remote>` stays as a reference-only entry (no snapshot, no clone).

Do the code first: everything else is checked against it. The clone is only read. On another machine, `aik ingest locate pebble-api ~/code/pebble-api` records where your clone is.

## Confluence

1. On the page: **... > Export > PDF**. For a whole space: **Space settings > Content tools > Export space > PDF**. Choose PDF, not HTML or XML.
2. Save the file in `sources/exports/` and run `aik ingest folder`. PDFs need `pdftotext` (`brew install poppler`).
3. Optional: say where it came from, so it can be exported again: `aik ingest pdf <file> --id <id> --note "Confluence space PAY, page 'Checkout design', 2026-11-15"`.

No Confluence connector exists: the tool only sees what you export. Menu names differ between Confluence versions.

## OneDrive and SharePoint

1. Word, PowerPoint, Excel: **File > Export > PDF** (or **Save as** PDF). Markdown notes: download them as they are.
2. Save them in `sources/exports/` and run `aik ingest folder`.

Same limit: no connector, so a changed document must be saved again.

## Markdown files

1. Copy them into `sources/exports/`.
2. Run `aik ingest folder`.

## Pull requests

1. Once: `gh auth login` ([GitHub CLI](https://cli.github.com)). The tool only reads pull requests.
2. Run `aik ingest github-pr owner/name --id app-prs --limit 50 --since 2026-06-01`.

## A recorded meeting

The tool cannot watch video or listen to audio. It needs the **transcript**.

1. Get it from the meeting tool and save it as `.vtt` (best: it keeps speakers and times) or `.txt`. Microsoft Teams: the meeting's **Recap > Transcript > Download**. Zoom: the cloud recording's **Audio transcript**, downloaded. Google Meet: the transcript document, **File > Download > Plain text**. Menu names change.
2. Put the date in the file name, `2026-11-10-planning.vtt`, and run `aik ingest folder`.
3. Only have the video? Transcribe it first with a speech-to-text tool your company allows (a recording may not be allowed to leave company tools), then follow step 2.

A transcript says why something was decided and who knows about it. What it says was built is checked against the code before any page states it.

## HTTPS pages (optional)

By default the engine does **not** fetch the network: you export offline and use `aik ingest folder`. To register a public `https://` page directly:

1. In `aik.config.yaml`, set `ingest.fetch_urls: true` (commented in new workspaces; migration 3→4 adds the block).
2. Run `aik ingest url https://… --id <id>` (or `node scripts/ingest.mjs url …`).

Rules: **https only**; URLs with embedded credentials are refused; fetched text is scanned like any import (secrets and personal-data patterns refuse the write). Each successful fetch records `source_url`, optional `etag`, and `last_checked`. Prior normalized text for a changed document is archived under `sources/history/<id>/` with `revisions` and `canonical_key` on the manifest entry. `aik sync` can re-fetch URL sources when the flag is on.

## Afterwards

- Each new source is `unverified` until `/aik-ingest` spot-checks it.
- Read the files in `sources/normalized/` for private content before you commit: they are what gets committed.
- To bring sources up to date later: [refresh.md](refresh.md).
- Tired of exporting? A team can have aik fetch some sources for it, only if each connector is confirmed first: `aik adapters` (optional; manual stays the default).
