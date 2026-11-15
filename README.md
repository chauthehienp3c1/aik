# aik

You have joined a team, or maintain one, with a lot of code, documents, pull requests and recordings. aik reads them and keeps a short, checkable knowledge base up to date: an orientation, a system map, a glossary, a reading path for each role, and a list of where documents and code disagree. Every statement cites the line it came from. What nobody could find out is a question, not a guess.

Four terms:

- A **workspace** is a team's knowledge-base folder, a git repository.
- A **source** is one thing brought in: a code repo, a document, a transcript.
- A **page** is a short Markdown file under `kb/`.
- A **finding** is a place where two sources disagree, left for a person to decide.

```mermaid
flowchart LR
  M[Code, docs, transcripts] -->|aik ingest| W[(Workspace)]
  W -->|/aik-onboard in Cursor| P[Pages and findings]
  P --> R[Read, ask, publish]
```

The terminal sets up and imports. **Cursor is required for the catch-up part**: writing pages and answering questions are `/aik-...` commands you type in Cursor chat.

You need:

- Node 18.17+ and git
- [Cursor](https://cursor.com)
- Mac, Linux or WSL

Status: working draft, v0.9.2. [What is and is not built](docs/status.md)

## You have just joined Pebble Pizza as a solution designer

They have a code repo, a Confluence space, a shared drive and recorded meetings.

> Everything you import is committed to the team's workspace repository: check your company's policy first.

1. **Install, once**

   ```bash
   curl -fsSL https://raw.githubusercontent.com/chauthehienp3c1/aik/v0.9.2/install.sh | bash
   aik --version
   ```

2. **Get the workspace**

   The team has one:

   ```bash
   git clone <its URL> pebble-aik
   aik add pebble-aik
   ```

   Nobody does:

   ```bash
   aik init pebble-aik --team "Pebble Pizza"
   ```

   Then, either way:

   ```bash
   cd pebble-aik
   aik status
   ```

   `aik status` says what to type next. If the team has already imported its sources, skip steps 3 and 4.

3. **Gather the material**

   Clone the code:

   ```bash
   git clone <code repo URL> ~/code/pebble-api
   ```

   Put everything else in one folder, `~/pebble-material`:

   | You have | Save it as |
   |---|---|
   | Confluence pages | PDF |
   | OneDrive files | PDF or Markdown |
   | A meeting | its transcript, `.vtt` (a recording alone is not enough) |

   [How to get each](docs/sources.md)

4. **Import**

   ```bash
   aik ingest repo ~/code/pebble-api --id pebble-api
   aik ingest folder ~/pebble-material
   ```

   You get one line per file: `added`, or `skipped` with the reason. Each source is now text under `sources/normalized/`. Nothing is summarised yet.

   | File | Result | What to do |
   |---|---|---|
   | `.pptx` slides | skipped | Save them as PDF |
   | `.mp4` recording | skipped | Bring the transcript |
   | A file holding a key | refused | Delete the key from the file, then import again |

5. **Onboard, in Cursor**

   File > Open Folder, choose `pebble-aik`. Then, in Cursor chat (not the terminal):

   ```text
   /aik-onboard
   ```

   Answer its five questions in one message (role: solution designer). Say "continue" after each stage.

6. **What you get**

   ```text
   kb/orientation.md            read first, ten minutes
   kb/system/map.md             the parts and how they connect
   kb/glossary.md               the team's words
   roles/solution-designer.md   your reading path
   kb/open-questions.md         what nobody could find out, and who to ask
   kb/doc-vs-code.md            where documents and code disagree
   ```

   These start as an agent's draft. The banner under each title says what has been checked.

   From the [demo](examples/demo-workspace/kb/orientation.md), a statement and its citation:

   > Kitchen tickets are published to the `kitchen-tickets` queue, and the kitchen display app consumes it. [^3]

   `[^3]` is `[pebble-api@2d462c2] src/kitchen/tickets.ts:1-2`.

   Finding F-0004: the design draft says tickets use a WebSocket; the code publishes to a queue.

7. **Ask**

   In Cursor chat (not the terminal):

   ```text
   /aik-ask
   how does a kitchen ticket reach the display?
   ```

   It cites its sources, or says they do not say.

   Not sure what to ask? In Cursor chat (not the terminal):

   ```text
   /aik-explore
   ```

   It plays a new joiner in your role, asks about this system, and answers from the sources. [Details](docs/explore.md)

8. **Lost?**

   ```bash
   aik status
   aik help
   ```

   `aik status` says what to do next. `aik help` lists every command.

## Later

1. **The code moved**

   ```bash
   git -C ~/code/pebble-api pull
   aik sync
   ```

   Then, in Cursor chat (not the terminal):

   ```text
   /aik-refresh
   ```

   [Details](docs/refresh.md)

2. **Share a copy**

   Markdown files:

   ```bash
   aik publish markdown
   ```

   A website:

   ```bash
   aik publish pages
   ```

   > A GitHub Pages site is public on most plans, even for a private repository.

3. **New release**

   ```bash
   aik self-update
   ```

   Then, in each workspace:

   ```bash
   aik upgrade
   ```

   [Details](docs/upgrading.md)

## Connect sources automatically (optional)

> Make the `<team>-aik` repository private before fetching automatically: what is fetched becomes text in git.

Everything above brings sources in by hand. That is the default and it always works. A team can instead let aik fetch some: Confluence, OneDrive, GitHub pull requests, or its own skill for Rally and recorded meetings.

1. **Nothing switches on for you.** `aik init` asks; the default is no. To skip, press Enter or pass `--adapters manual`. `AIK_INSTALL_POLICY=never` removes the questions.
2. **Every connector is its own yes.** Aik shows its package, version, source, licence, what it reads and where it connects, then asks `[y/N]`. A yes adds one entry to `.cursor/mcp.json`, which is not committed. Nothing installs globally. There is no "all".
3. **Look, or change your mind**

   ```bash
   aik adapters
   aik adapters remove confluence
   ```

4. **Add your team's own.** Put a skill in `adapters/<name>/` whose `SKILL.md` says `provides: docs.fetch` (never inside `.aik/`). Then run `aik adapters set confluence skill:<name>` and open a pull request: the choice is committed.
5. **Keep a choice to yourself.** Add `--personal`, or set `AIK_ADAPTER_CONFLUENCE`. It stays on your machine in `.aik/local.yaml`, which is git-ignored.
6. **Protect the choice.** Put your team in `.github/CODEOWNERS` and turn on "Require review from Code Owners" for the default branch.

[What each provider must offer, the pinned connectors, the safety rules](engine/adapters/README.md)

More: [reference](docs/reference.md), [install and removal](docs/install.md).

Licensed under the [Apache License 2.0](LICENSE).
