# Adapters (inputs)

Each input type has one adapter. All adapters share one contract, so the knowledge-building skills never care where something came from:

1. **Produce** a Markdown file with metadata in `sources/normalized/<id>.md`:
   frontmatter (`source_id`, `type`, `location`, `trust`, `fetched`, `commit` for repos, `meeting_date` for transcripts, `content_hash`, `adapter`), then the content as Markdown.
2. **Record** the source in `sources/manifest.yaml`: `id`, `type`, `location`, `trust` tier, `commit` (repos), `fetched` date, `modified` date (when the content last actually changed), `content_hash` (of the raw input), `normalized_hash` (of the normalized file as written; `lint-kb` refuses quotes against a file that no longer matches it), `normalized` path, and a `reliability` verdict (`unverified` until someone spot-checks it).
3. **Never copy** code repositories into the workspace, and never write outside `sources/normalized/`, `sources/manifest.yaml`, `aik.config.yaml` (its `sources` block) and `.aik/local.yaml`. (A provider from [Connecting sources automatically](#connecting-sources-automatically-optional) writes raw fetches only to `sources/exports/`.)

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
| [publish-site](publish-site.md) | **publish hook** | team skill / MCP / CLI (not ingest) | `aik publish site` → handover bundle v1 (`handover.json` + `pages/`) | - |

The agent instructions that apply to every adapter (picking an id, spot-checking reliability, what to do with failures) live in the `aik-ingest` skill; the scripts do the deterministic conversion.

Run an adapter with `node scripts/ingest.mjs <type> <input> --id <id>`; see `node scripts/ingest.mjs --help`.

## Writing a new adapter

Add `scripts/adapters/<type>.mjs` exporting `async function ingest(options)` that returns
`{ markdown, metadata: { location, contentHash, commit?, modified?, ... }, notes[] }`, add the type to `scripts/lib/constants.mjs` and the two schema enums, and add `<type>.md` here.
Pass arguments to subprocesses as argument arrays, never through a shell string; validate anything user-supplied (ids, repo names, URLs, dates); never write credentials to the output.

## Connecting sources automatically (optional)

**Manual is the default.** Every source type is brought in the way described above: export it, save it in `sources/exports/`, run `aik ingest folder`. Nothing on this page changes that unless a person chooses it, source type by source type.

A *provider* is what fetches a type's content instead of you exporting it: a team skill, an MCP server or a command-line program. A provider only ever **fetches raw content into `sources/exports/`** (git-ignored). The adapters above then normalize it into `sources/normalized/`, and only that normalized text and the manifest are committed. Pages cite the normalized file, exactly as with a manual export.

### The contract: capabilities a provider offers

A provider says what it can do with these names, and nothing else counts. **Read-only**, unless its entry says `write: true` (nothing in aik needs writing).

| Capability | For | What it returns |
|---|---|---|
| `docs.fetch` | Confluence | one page as Markdown or PDF, with its title, URL, version and last-modified date |
| `docs.search` | Confluence | candidate pages for a query (title, URL, snippet); never saved |
| `files.fetch` | OneDrive / SharePoint, Markdown, PDF | one file by path or URL, as PDF or Markdown |
| `transcripts.get` | Teams, Zoom | the speakers, the text with timestamps, the meeting date and the source URL; saved as `.vtt`, or Markdown that keeps the same four things |
| `tickets.get` | Rally | work items: id, title, state, owner, iteration, description, last-modified date, URL |
| `code.prs` | GitHub pull requests | number, title, state, dates, author, labels, changed files, description, reviews |
| `site.publish` | Website / GitHub Pages (publish only) | handover export of pages + sidebar manifest; build and deploy stay with the team skill |

A transcript without speakers or timestamps cannot be cited (see [transcript](transcript.md)), so `transcripts.get` must return them.

### Choosing a provider

`aik adapters` lists each source type, its provider, who chose it and anything wrong with it. The values:

| Value | Meaning |
|---|---|
| `manual` | the default: export, then `aik ingest folder`. Never needs writing down |
| `{ use: own, todo: true }` | your team will supply its own provider later; `aik adapters` keeps reminding you, and until then it is manual |
| `{ kind: skill, name: <name>, path: adapters/<name> }` | a skill of your team's. It lives **in the workspace, in `adapters/<name>/`**, never in `.aik/` (the upgrade overwrites everything there), and its `SKILL.md` frontmatter says what it provides: `provides: [docs.fetch, docs.search]` |
| `{ kind: mcp, server: <name> }` | an MCP server set up in `.cursor/mcp.json` |
| `{ kind: cli, command: <program> }` | one program on `PATH` (no arguments, no shell) |
| `{ enabled: false }` | switched off |

Any entry may add `approved_by: "<name>"` (who agreed to it; informational) and, for the three provider kinds, `write: true`.

Who decides, first match wins:

1. `aik.config.yaml`, `adapters:` with `required: true` (or `adapters_policy.enforce_team` on team skill/mcp/cli entries). Team: committed, changed by pull request. If a required provider is not usable on this machine, the type stays **manual export only** (no built-in connector substitute).
2. `aik.config.yaml`, `adapters:` without `required`. Team.
3. A built-in connector already present in `.cursor/mcp.json` (from an earlier consent). Connector.
4. Personal: `AIK_ADAPTER_<TYPE>` (`AIK_ADAPTER_CONFLUENCE`, …) then `.aik/local.yaml` `adapters:`. Overrides of a required team entry need `aik adapters set --personal --break-glass` (refused in CI); logged in `.aik/local.yaml` `break_glass:`.
5. The engine default: `manual`.

```bash
aik adapters                                  # the table
aik adapters set rally own                    # the team will write its own later
aik adapters set confluence skill:confluence-export     # checks adapters/confluence-export/SKILL.md says provides: docs.fetch
aik adapters set onedrive mcp:ms-365 --personal         # only on this machine
aik adapters set publish-site skill:github-pages        # aik publish site hands off to adapters/github-pages/SKILL.md
aik adapters remove confluence                # back to manual; removes a connector aik set up
```

`set` and `remove` change only the `adapters:` block (comments elsewhere in the file stay). `aik lint` checks the block, and `aik status` shows what is active and points out a provider that already exists but nobody chose: it never switches by itself.

**Transcripts** are one entry for both providers or one each: `transcript: manual`, or `transcript:` with `teams:` and `zoom:` under it. **Zoom and Rally have no built-in connector**: aik does not ship a live connection to either. They stay manual (export, then ingest), or `own`: write a skill that provides `transcripts.get` or `tickets.get`, put it in `adapters/`, and run `aik adapters set`.

### Built-in connectors (pinned)

Optional, set up only after a person confirms **that connector** (one question each, default No; there is no "all"). Setting one up adds one entry to this workspace's `.cursor/mcp.json`, which is git-ignored; Cursor starts it on demand. Nothing is installed globally, aik runs no package manager, and no secret is written: credentials are `${env:NAME}` references to variables you set yourself. `AIK_INSTALL_POLICY=never` turns every set-up off.

| For | Connector | Version | Source | Licence | Runs |
|---|---|---|---|---|---|
| Confluence (preferred) | Atlassian Remote MCP Server | hosted by Atlassian (`/v2/mcp`), not pinnable | [atlassian/atlassian-mcp-server](https://github.com/atlassian/atlassian-mcp-server) | Apache-2.0 | on Atlassian's servers; sign in with OAuth |
| Confluence | `mcp-atlassian` | 0.24.4 | [sooperset/mcp-atlassian](https://github.com/sooperset/mcp-atlassian) | MIT | `uvx mcp-atlassian@0.24.4`, with `READ_ONLY_MODE=true` |
| OneDrive / SharePoint | Softeria `ms-365-mcp-server` | 0.185.0 | [Softeria/ms-365-mcp-server](https://github.com/Softeria/ms-365-mcp-server) | MIT | `npx -y @softeria/ms-365-mcp-server@0.185.0 --preset onedrive --read-only` |
| GitHub pull requests | `github-mcp-server` | v2.1.0 | [github/github-mcp-server](https://github.com/github/github-mcp-server) | MIT | `docker run -i --rm ghcr.io/github/github-mcp-server:v2.1.0`, with `GITHUB_READ_ONLY=1` |

The hosted Atlassian server cannot be switched to read-only by aik: it also offers write tools, and your Atlassian permissions decide what it may do. Turn its write tools off in Cursor, or pick `mcp-atlassian`, whose entry sets read-only. `aik adapters set <type> connector:<id>` shows the package, version, source, licence, how it runs, what it can access and where it connects, then asks; in a script, `--yes-install <type>` is the explicit yes for that one type (`aik init` takes the same flag and `--adapters manual|detect`). A config file can never say yes.

### Team skills and tools in the workspace folder

A team's workspace (`pebble-aik`, `acme-aik`, …) is where **skills, MCP configs, and adapter folders live in git**:

- Put fetch skills under `adapters/<name>/` with `SKILL.md` frontmatter `provides: [docs.fetch]` (or the capability the type needs). Never under `.aik/` (upgrades overwrite there).
- Optional Cursor skills under `.cursor/skills/<name>/` are scanned too.
- Commit the team's choice in `aik.config.yaml` `adapters:` (open a pull request). Personal overrides belong in `.aik/local.yaml` only.

To **discover** what sibling repositories already ship: `aik adapters discover --repos <path>,<path>` or `aik init <name> [path] --discover-repos <paths>`. Suggestions land in `.aik/discover/suggestions.yaml` (git-ignored). Apply one with `aik adapters apply-discover <type> [--from <index>]`, which copies a discovered skill into `adapters/` and records the team adapter.

At init, `aik init … --kb-template <folder|git-url[@commit]>` can copy a starter `kb/` tree into the workspace and record `kb.template` in config; team edits to `kb/` are never overwritten by upgrade (only untouched placeholders refresh).

### Rules every provider follows

- Read-only. Fetch, never change the source system.
- Raw content goes to `sources/exports/` and nowhere else. Never write to `kb/`, `sources/normalized/` or the manifest by hand.
- No credential in the repository: not in `aik.config.yaml`, not in `.cursor/mcp.json`, not in a skill. `aik lint` rejects secret-looking values in both files.
- Make the workspace repository **private** before fetching automatically: what is fetched becomes normalized text in git.
- Changes to `adapters/` and `aik.config.yaml` need a code owner's review: a new workspace has `.github/CODEOWNERS` with a placeholder owner (`aik status` warns until you replace it), and the repository needs branch protection with "Require review from Code Owners". A team skill is agent instructions that run with a person's own credentials.
- An engine upgrade never changes `adapters:`, never touches `adapters/` and never enables or sets up a connector. It may say that a new one exists.
