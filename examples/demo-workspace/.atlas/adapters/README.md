# Adapters (inputs)

Each input type has one adapter. All adapters share one contract, so the knowledge-building skills never care where something came from:

1. **Produce** a Markdown file with metadata in `sources/normalized/<id>.md`:
   frontmatter (`source_id`, `type`, `location`, `trust`, `fetched`, `commit` for repos, `meeting_date` for transcripts, `content_hash`, `adapter`), then the content as Markdown.
2. **Record** the source in `sources/manifest.yaml`: `id`, `type`, `location`, `trust` tier, `commit` (repos), `fetched` date, `modified` date (when the content last actually changed), `content_hash` (of the raw input), `normalized_hash` (of the normalized file as written; `lint-kb` refuses quotes against a file that no longer matches it), `normalized` path, and a `reliability` verdict (`unverified` until someone spot-checks it).
3. **Never copy** code repositories into the workspace, and never write outside `sources/normalized/`, `sources/manifest.yaml`, `atlas.config.yaml` (its `sources` block) and `.atlas/local.yaml`.

Skills read **only** `sources/normalized/` and the code repositories themselves. Pages cite lines of the normalized files with a verbatim quote, so **never edit a normalized file by hand**: fix the raw export and re-ingest.

| Adapter | Status | Implemented as | Relies on | Default trust |
|---|---|---|---|---|
| [repo](repo.md) | implemented | script (`scripts/adapters/repo.mjs`) | `git` | code |
| [markdown](markdown.md) | implemented | script | - | human-docs |
| [pdf](pdf.md) | implemented | script | `pdftotext` (poppler) | human-docs |
| [transcript](transcript.md) | implemented | script | - | transcript |
| [github-pr](github-pr.md) | implemented | script | `gh` (GitHub CLI), logged in | history |
| [confluence](confluence.md) | **not implemented** | agent instructions for the interim route only | - | human-docs |
| [onedrive](onedrive.md) | **not implemented** | agent instructions for the interim route only | - | human-docs |
| [rally](rally.md) | **not implemented** | agent instructions for the interim route only | - | tickets |

The agent instructions that apply to every adapter (picking an id, spot-checking reliability, what to do with failures) live in the `atlas-ingest` skill; the scripts do the deterministic conversion.

Run an adapter with `node scripts/ingest.mjs <type> <input> --id <id>`; see `node scripts/ingest.mjs --help`.

## Writing a new adapter

Add `scripts/adapters/<type>.mjs` exporting `async function ingest(options)` that returns
`{ markdown, metadata: { location, contentHash, commit?, modified?, ... }, notes[] }`, add the type to `scripts/lib/constants.mjs` and the two schema enums, and add `<type>.md` here.
Pass arguments to subprocesses as argument arrays, never through a shell string; validate anything user-supplied (ids, repo names, URLs, dates); never write credentials to the output.
