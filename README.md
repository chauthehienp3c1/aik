# team-atlas

You have joined a team with a mountain of code, documents, pull requests and recordings. atlas reads it for you and writes a short knowledge base you can check: an orientation, a system map, a glossary, a reading path for your role, and a list of where documents and code disagree. Every statement cites the line it came from; what nobody could find out is a question, never a guess.

Four words. A **workspace** is a team's knowledge-base folder, a git repository. A **source** is one thing brought in: a code repo, a document, a transcript. A **page** is a short Markdown file under `kb/`. A **finding** is a place where two sources disagree, left for a person to decide.

```mermaid
flowchart LR
  M[Code, docs, transcripts] -->|atlas ingest| W[(Workspace)]
  W -->|/atlas-onboard in Cursor| P[Pages and findings]
  P --> R[Read, ask, publish]
```

The terminal sets up and imports. **Cursor is required for the catch-up part**: writing pages and answering questions are `/atlas-...` commands you type in Cursor chat. You need Node 18.17+, git and [Cursor](https://cursor.com), on Mac, Linux or WSL. Working draft, v0.6.0: [what is and is not built](docs/status.md).

## You have just joined Pebble Pizza as a solution designer

They have a code repo, a Confluence space, a shared drive and recorded meetings.

> Everything you import is committed to the team's workspace repository: check your company's policy first.

1. **Install, once:** `curl -fsSL https://raw.githubusercontent.com/chauthehienp3c1/team-atlas/v0.6.0/install.sh | bash`, then `atlas --version`.
2. **Get the workspace.** The team has one: `git clone <its URL> pebble-atlas`, then `atlas add pebble-atlas`. Nobody does: `atlas init pebble-atlas --team "Pebble Pizza"`. Then `cd pebble-atlas` and `atlas status`: it says what to type next, and skips steps 3 and 4 if the team already imported its sources.
3. **Gather the material.** `git clone` the code. Export Confluence pages as PDF, download OneDrive files as PDF or Markdown, and each meeting's transcript as `.vtt` (a recording alone is not enough). Put them in one folder, `~/pebble-material`. [How to get each](docs/sources.md)
4. **Import.** `atlas ingest repo ~/code/pebble-api --id pebble-api`, then `atlas ingest folder ~/pebble-material`. You get one line per file: added, or skipped with the reason (a `.pptx` or `.mp4` is skipped: save slides as PDF, bring the transcript; a file holding a key is refused until you delete the key and run it again). Each source is now text under `sources/normalized/`; nothing is summarised yet.
5. **Onboard, in Cursor.** File > Open Folder, choose `pebble-atlas`. In chat type `/atlas-onboard`, answer its five questions in one message (role: solution designer), then say "continue" after each stage.
6. **What you get:**

   ```text
   kb/orientation.md            read first, ten minutes
   kb/system/map.md             the parts and how they connect
   kb/glossary.md               the team's words
   roles/solution-designer.md   your reading path
   kb/open-questions.md         what nobody could find out, and who to ask
   kb/doc-vs-code.md            where documents and code disagree
   ```

   These start as an agent's draft; the banner under each title says what has been checked. From the [demo](examples/demo-workspace/kb/orientation.md), a statement and its citation: "Kitchen tickets are published to the `kitchen-tickets` queue, and the kitchen display app consumes it. [^3]", where `[^3]` is `[pebble-api@2d462c2] src/kitchen/tickets.ts:1-2`. Finding F-0004: the design draft says tickets use a WebSocket; the code publishes to a queue.
7. **Ask.** In Cursor chat: `/atlas-ask`, then "how does a kitchen ticket reach the display?". It cites its sources, or says they do not say.
8. **Lost?** `atlas status`, or `atlas help` for every command.

## Later

1. The code moved: `git -C ~/code/pebble-api pull`, `atlas sync`, then `/atlas-refresh` in Cursor. [Details](docs/refresh.md)
2. Share a copy: `atlas publish markdown`, or `pages` for a site.

   > A GitHub Pages site is public on most plans, even for a private repository.
3. New release: `atlas self-update`, then `atlas upgrade` in each workspace. [Details](docs/upgrading.md)

More: [reference](docs/reference.md), [install and removal](docs/install.md).

Licensed under the [Apache License 2.0](LICENSE).
