# Add your sources

Pick what you have. Each kind is two or three lines.

> **Sensitive data.** Everything you ingest is committed to the team's workspace repository: check your company's policy first, and keep the workspace on your company's own git host.

## A folder of mixed files (the quick way)

1. **Put the files** in `sources/exports/` (git-ignored, never committed), or any folder.
2. **Import them:**

   ```bash
   atlas ingest folder
   ```

   Or name a folder: `atlas ingest folder <path>`.
3. **Read the report.** Each file says what happened and what it could not tell.
4. **Spot-check.** In Cursor chat (not the terminal):

   ```text
   /atlas-ingest
   ```

   It checks the new sources against the code.

The command picks the adapter by file type: `.md` and text documents, `.pdf`, `.vtt` and `.txt` transcripts. It does not guess what matters:

- **Who wrote it.** A file does not say, so a document is stored at the lowest trust tier, `ai-or-undated`, and the report says so. If people wrote the documents, run `atlas ingest folder --trust human-docs`. A document that says an AI wrote it stays `ai-or-undated` regardless.
- **When.** A meeting date is taken from the file name when it has one (`2026-11-10-sync.vtt`). Otherwise the file's own date is recorded and the report says it may be the download date; pass `--date YYYY-MM-DD` to fill the gap for transcripts, or rename the file.
- **A credential in the text.** The file is refused and nothing is written for it.
- **Anything else** (Word, slides, spreadsheets, web pages, archives, video, audio) is left alone with one line on how to get it into a form the tool reads.

Running it again is safe: unchanged files are reported as unchanged and nothing is rewritten.

## Code repository

1. **Clone it**, anywhere:

   ```bash
   git clone <url> ~/code/pebble-api
   ```
2. **Import it**, in the terminal:

   ```bash
   atlas ingest repo ~/code/pebble-api --id pebble-api
   ```

   Or in Cursor chat (not the terminal):

   ```text
   /atlas-ingest
   the code is at ~/code/pebble-api
   ```

Do the code first: everything else is checked against it. The clone is only read. On another machine, `atlas ingest locate pebble-api ~/code/pebble-api` records where your clone is.

## Confluence

1. On the page: **... > Export > PDF**. For a whole space: **Space settings > Content tools > Export space > PDF**. Choose PDF, not HTML or XML.
2. Save the file in `sources/exports/` and run `atlas ingest folder`. PDFs need `pdftotext` (`brew install poppler`).
3. Optional: say where it came from, so it can be exported again: `atlas ingest pdf <file> --id <id> --note "Confluence space PAY, page 'Checkout design', 2026-11-15"`.

No Confluence connector exists: the tool only sees what you export. Menu names differ between Confluence versions.

## OneDrive and SharePoint

1. Word, PowerPoint, Excel: **File > Export > PDF** (or **Save as** PDF). Markdown notes: download them as they are.
2. Save them in `sources/exports/` and run `atlas ingest folder`.

Same limit: no connector, so a changed document must be saved again.

## Markdown files

1. Copy them into `sources/exports/`.
2. Run `atlas ingest folder`.

## Pull requests

1. Once: `gh auth login` ([GitHub CLI](https://cli.github.com)). The tool only reads pull requests.
2. Run `atlas ingest github-pr owner/name --id app-prs --limit 50 --since 2026-06-01`.

## A recorded meeting

The tool cannot watch video or listen to audio. It needs the **transcript**.

1. Get it from the meeting tool and save it as `.vtt` (best: it keeps speakers and times) or `.txt`. Microsoft Teams: the meeting's **Recap > Transcript > Download**. Zoom: the cloud recording's **Audio transcript**, downloaded. Google Meet: the transcript document, **File > Download > Plain text**. Menu names change.
2. Put the date in the file name, `2026-11-10-planning.vtt`, and run `atlas ingest folder`.
3. Only have the video? Transcribe it first with a speech-to-text tool your company allows (a recording may not be allowed to leave company tools), then follow step 2.

A transcript says why something was decided and who knows about it. What it says was built is checked against the code before any page states it.

## Afterwards

- Each new source is `unverified` until `/atlas-ingest` spot-checks it.
- Read the files in `sources/normalized/` for private content before you commit: they are what gets committed.
- To bring sources up to date later: [refresh.md](refresh.md).
- Tired of exporting? A team can have atlas fetch some sources for it, only if each connector is confirmed first: `atlas adapters` (optional; manual stays the default).
