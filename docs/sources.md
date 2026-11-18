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
   /aik-add
   ```

   Everyday name for the same ingest skill; it spot-checks what came in.

The command picks the adapter by file type: `.md` and text documents, `.pdf`, `.vtt` and `.txt` transcripts. It does not guess what matters:

- **Who wrote it.** A file does not say, so a document is stored at the lowest trust tier, `ai-or-undated`, and the report says so. If people wrote the documents, run `aik ingest folder --trust human-docs`. A document that says an AI wrote it stays `ai-or-undated` regardless.
- **When.** A meeting date is taken from the file name when it has one (`2026-11-10-sync.vtt`). Otherwise the file's own date is recorded and the report says it may be the download date; pass `--date YYYY-MM-DD` to fill the gap for transcripts, or rename the file.
- **A credential in the text.** The file is refused and nothing is written for it.
- **Anything else** (Word, slides, spreadsheets, web pages, archives, video, audio) is left alone with one line on how to get it into a form the tool reads.

Running it again is safe: unchanged files are reported as unchanged and nothing is rewritten.

## Anything, in one command

```bash
aik ingest ./handover-pack ./budget.xlsx report.docx notes.pdf https://example.com/runbook ~/code/billing-api
```

`aik ingest <item>...` takes folders, single files, `https://` web pages and code repositories in any mix. A folder is read file by file; a folder that holds `.git` (or a link such as `https://github.com/org/name`, or a git URL) is a code repository, ingested as code. It prints one line per item; an item that fails never stops the others, and the exit status is 1 if any item failed. Run it again any time: what did not change is left alone (`unchanged`).

| What | How it is read |
|---|---|
| `.docx` | headings, lists, links and **tables as Markdown tables** (via mammoth) |
| `.xlsx` / `.xlsm` | **every sheet is its own section**, cells as a Markdown table; formulas give their last value; dates are dates |
| `.pdf` | the text layer, page by page (via pdfjs; no `pdftotext` needed). A page without text is named; a scanned PDF is reported with what to do (there is no OCR) |
| `.html` / a web page | Markdown; a web page is cut to its article when that keeps most of its text, otherwise the whole page is kept; tables stay tables |
| `.zip` | every file inside, by these same rules, nested archives included; hidden and system files are counted, not read |
| `.md` `.txt` `.vtt` | as they are (a `.txt` with timestamps or speaker turns is a transcript) |

Limits: one archive tree shares one budget (1000 files, 300 MB unpacked, 3 levels deep; sizes are counted from what really comes out, not from the archive's header), one item holds at most 200 MB of converted text, and one batch takes at most 5000 files; anything left out is named with the reason, and a batch over its limit is refused before anything is written. A link with a scheme other than https, http or mailto (`javascript:`, `data:`, ...) is removed from converted pages and Word files.

Whatever cannot be carried over is **listed, never skipped quietly**: pictures (the alt text stays), charts, cell comments, merged ranges, header and footer text, pages without a text layer, embedded media. The same list is written at the end of the converted Markdown under "Not converted". Audio, video, pictures, slide decks (`.pptx`), `.odt`, `.rtf` and `.csv` are not read in this version; the line for each says what to do (for a deck: save it as PDF). A file you name that gives nothing counts as failed; the same file found inside a folder or archive is listed as "not read".

Converted files are placed in the workspace under `.aik/added/` (kept out of git, and out of the folder `aik ingest folder` reads by default) and brought in with the same rules as `aik ingest folder`: a new source is trust `ai-or-undated` unless you pass `--trust human-docs`, text that looks like a credential is refused before anything is written (a PDF, a note, a page: the check runs on the converted text), and `--date`, `--note` and `--no-index` work as before. The older `aik ingest folder`, `aik ingest repo`, `markdown`, `pdf`, `transcript`, `github-pr`, `url`, `scan`, `locate` and `mark` are unchanged (a folder named like one of them is written `./folder`).

**No workspace yet?** The first `aik ingest` on a machine with none creates one at `~/aik-knowledge` (set `AIK_KNOWLEDGE_DIR` to an absolute path to put it elsewhere), records it, and prints one line saying where. Nothing leaves the computer. Later runs find it as the only workspace; `--ws <name>` picks another.

Needs the engine's libraries, installed by `install.sh` and `aik update` with `npm ci --omit=dev` (network access to the npm registry; there is no offline bundle yet). Reading PDFs needs Node.js 20 or newer.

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
   /aik-add ~/code/pebble-api https://github.com/pebble/pebble-web.git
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

Rules: **https only**; URLs with embedded credentials, and addresses on this machine or a private network, are refused: by name, by address, **and by what the name resolves to** (every address must be public: not loopback, private, link-local such as 169.254.169.254, CGNAT, multicast or reserved, nor an IPv6 equivalent), the connection is made only to an address that passed (so a name that answers differently later cannot reach a private one), every redirect is checked again, and one 30-second deadline covers the whole fetch; a page that contains a **secret** is refused whole. A page that contains **personal data** (an e-mail address or a phone number) is **not** refused: it is brought in and the personal data is reported (the kind and the line, never the value) for a person to decide; remove it by fixing the source and ingesting again (`aik ingest scan` lists it any time). When started through `aik`, an HTML page is stored as Markdown, not as raw HTML. `aik ingest https://…` (the mixed form above) names the page explicitly (a repository link, such as `https://github.com/org/name` or a `.git` address, gets the same address check; for a git server on a private network use `aik ingest repo <url>`). That repository host check is advisory: git resolves the name again when it clones, so the check stops a mistake or a pasted private address, not a hostile DNS server; the web-page fetch, which connects to the address it checked, is the one that is enforced and does not need `ingest.fetch_urls`; it stores the page as a Markdown source, and `aik sync` does not re-fetch it. Each successful fetch records `source_url`, optional `etag`, and `last_checked`. Prior normalized text for a changed document is archived under `sources/history/<id>/` with `revisions` and `canonical_key` on the manifest entry. `aik sync` can re-fetch URL sources when the flag is on.

## Afterwards

- Each new source is `unverified` until `/aik-add` (or `/aik-ingest`) spot-checks it.
- Read the files in `sources/normalized/` for private content before you commit: they are what gets committed.
- To bring sources up to date later: [refresh.md](refresh.md).
- Tired of exporting? A team can have aik fetch some sources for it, only if each connector is confirmed first: `aik adapters` (optional; manual stays the default).
