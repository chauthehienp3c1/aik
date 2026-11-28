# Installing aik

## Ways to install

**Restricted network (git only):**

```bash
git clone https://github.com/chauthehienp3c1/aik.git ~/aik
bash ~/aik/bin/install
# if `aik update` cannot find your clone:
export AIK_ENGINE_SOURCE=~/aik
```

| Way | Command |
|---|---|
| **git clone + `bin/install`** (primary in the README; no curl) | `git clone https://github.com/chauthehienp3c1/aik.git ~/aik && bash ~/aik/bin/install` |
| **curl one-liner** (alternative) | `curl -fsSL https://raw.githubusercontent.com/chauthehienp3c1/aik/main/install.sh \| bash` (add `--version vX.Y.Z` for a release tag) |
| **Update from the same clone** | `bash ~/aik/bin/install` (latest `main`, ff-only) or `bash ~/aik/bin/install v0.19.0` |
| **Company mirror** | `AIK_REPO_URL=https://git.example.com/aik.git bash ~/aik/bin/install` |
| **Offline** | On a connected machine: `git archive --format=tar.gz -o aik.tgz v0.19.0`; copy the tarball; extract; `bash <dir>/bin/install v0.19.0` |

The release is in the curl URL (`v0.19.0`), so what you run is exactly the file at that tag, and it installs that same release. To read it first: `curl -fsSL <url> | less`. To see what it would do without doing it: `curl -fsSL <url> | bash -s -- --dry-run`.

`bin/install` keeps (or clones) a source tree at `${AIK_SRC_DIR:-$HOME/aik}`, checks out `main` or a tag, runs `install.sh` with `AIK_INSTALL_SOURCE` (no second network fetch for the engine), then `aik update` and `aik --version`. For later `aik update` without hitting GitHub, export `AIK_ENGINE_SOURCE` to the same clone path (`bin/install` sets this when it runs).

Run once per machine. Works on macOS, Linux and WSL. **Native Windows is not covered**: use WSL. Needs Node.js 18.17+ and git.

## What it does

It prints this before doing anything:

```text
aik installer
  release:   v0.19.0  (from https://github.com/chauthehienp3c1/aik.git)

This will, and nothing else:
  1. put the engine in              ~/.aik/engine   (a git checkout; no sudo)
  2. link the aik command           /opt/homebrew/bin/aik -> ~/.aik/engine/bin/aik
     (/opt/homebrew/bin: already on your PATH and writable by you)
     then installs its document libraries with npm ci --omit=dev (needs network access to the npm registry)
  3. install the Cursor skill       ~/.cursor/skills/aik/SKILL.md   (/aik)
     and one Cursor command per verb ~/.cursor/skills/aik-<verb>/SKILL.md   (/aik-ask, /aik-onboard, ...; only folders that are ours)
  4. install the always-applied rule  ~/.cursor/rules/aik-professional-work.mdc   (professional work standard)
     and install it for Claude Code    ~/.claude/rules/aik-professional-work.md   (only if ~/.claude exists)
     and install it for Codex          ~/.codex/AGENTS.md   (only if the Codex home exists; one marked block, your own text stays as it is)
     and install it for Antigravity    ~/.gemini/config/rules/aik-professional-work.md   (only if ~/.gemini exists)
     (a file with that name that is not ours is left alone)
/opt/homebrew/bin is already on your PATH, so no shell startup file is edited. Nothing uses sudo.
```

Then it does those four things (the third installs `/aik` and the nineteen `/aik-<verb>` commands, the fourth the professional-work rule), runs `aik --version` to check, and ends with either `aik is ready` or exactly one command to run in the current terminal.

Between steps 1 and 2 it installs the engine's document libraries, the readers behind `aik ingest <item>...` (Word, Excel, PDF, HTML, zip), from the release's `package-lock.json` with `npm ci --omit=dev`. That needs network access to the npm registry. It runs before the command is linked, so an offline install stops with one clear message and changes nothing else; run it again when connected. There is no offline bundle yet (a vendored one is a later addition), so a machine without internet access cannot install them; the step cannot be skipped on a real machine (`AIK_SKIP_DEPS` is honoured only together with `AIK_TEST=1`, which the tests set). Workspaces need none of these libraries.

## Updating

```bash
aik update                  # engine, Cursor commands, and every workspace in `aik list`, in one run
aik update --check          # only report: the engine, the commands, and which workspaces are behind
aik update --to v0.4.1      # a named release (an older one only when you ask for it by name)
aik update --no-workspaces  # the engine and the Cursor commands only; the workspaces wait for the next run
aik update -f|--force       # overwrite foreign Cursor rules/skills and every engine-managed workspace file (no backup); Codex: block only
```

One run does these things, in this order. It moves `~/.aik/engine` to the latest release; it installs or refreshes `/aik` and the nineteen `/aik-<verb>` commands **from the new engine** (the command starts the new `bin/aik` for this part, so one run is enough); and it brings every workspace in `aik list` up to that engine, with the logic and safety of `aik upgrade` ([upgrading.md](upgrading.md)). Each workspace gets one line: `upgraded from X to Y`, `already current`, or `skipped` with the reason. A recorded folder that is gone, is not a workspace, or fails is reported and does not stop the others; the exit status is 1 if any workspace was not brought level, otherwise 0. It never runs git in a workspace: the refreshed files are ordinary uncommitted changes there, to commit when convenient (a team may still review them as a pull request). It is safe to repeat: with the engine already current it still levels a lagging workspace and restores a missing command, and a second run changes nothing. It refuses if the installed engine has local changes, and it only manages the engine in `~/.aik/engine`; a clone you keep elsewhere you update with git, then `aik upgrade <folder>` in each workspace. A workspace you have just cloned is recorded first (`aik add <folder>`), then `aik update` reaches it (or `aik upgrade <folder>` for that one alone). The old command `self-update` no longer exists; the one-time step for a machine that still has 0.9.x is in [upgrading.md](upgrading.md).

## What lives where

| Path | What | Written by |
|---|---|---|
| `~/.aik/engine/` | the engine, a git checkout of a release | the installer, `aik update` |
| `~/.aik/workspaces.json` | name, team, folder and date of each workspace `aik init` or `aik add` recorded. Nothing else. | `aik init`, `aik add` |
| `aik` in a PATH folder (above) | a symbolic link to `~/.aik/engine/bin/aik` | the installer |
| one marked line in your shell startup file | only when no PATH folder was writable (above) | the installer, `aik update` |
| `~/.aik/repos/<workspace>/<id>/` | the clones `aik ingest repo <git URL>` makes (a normal git clone: delete one and the next ingest of that URL makes it again) | `aik ingest repo` |
| `~/.aik/defaults.json` | the default workspace saved for a folder by `aik use`: folder and workspace folder, nothing else | `aik use` |
| `~/.cursor/skills/aik/SKILL.md` | the `/aik` skill: `/aik [@workspace] <verb>` dispatches to a command; with no verb it explains aik and finds or creates a workspace | the installer, `aik update`, `aik init` (installed engine only) |
| `~/.cursor/skills/aik-<verb>/SKILL.md` (19) | one thin router per verb, generated from one template: it finds the workspace (`aik resolve`) and follows that workspace's own `.aik/skills/<verb>/SKILL.md` | the installer, `aik update`, `aik init` (installed engine only) |
| `~/.claude/skills/aik(-<verb>)/SKILL.md` (20) | the same `/aik` and `/aik-<verb>` routers for Claude Code, written only when `~/.claude` already exists | the installer, `aik update`, `aik init` |
| `~/.agents/skills/aik(-<verb>)/SKILL.md` (20) | the same `/aik` and `/aik-<verb>` routers for OpenAI Codex, written only when the Codex home already exists | the installer, `aik update`, `aik init` |
| `~/.gemini/config/skills/aik(-<verb>)/SKILL.md` (20) | the same `/aik` and `/aik-<verb>` routers for Google Antigravity (app, CLI and IDE), written only when `~/.gemini` already exists | the installer, `aik update`, `aik init` |
| `~/.cursor/rules/aik-professional-work.mdc` | the professional work rule, `alwaysApply: true`: how to understand a request, scale and verify an answer, and which playbook to read first | the installer, `aik update`, `aik init` (installed engine only) |
| `~/.claude/rules/aik-professional-work.md` | the same rule for Claude Code, written only when `~/.claude` already exists ([user-level rules](https://code.claude.com/docs/en/memory): files there without a `paths` field load at launch) | the installer, `aik update`, `aik init` |
| `~/.codex/AGENTS.md` (or `$CODEX_HOME/AGENTS.md`) | the same rule for OpenAI Codex, as one marked block inside your own file, written only when the Codex home already exists and no non-empty `AGENTS.override.md` is there | the installer, `aik update`, `aik init` |
| `~/.gemini/config/rules/aik-professional-work.md` | the same rule for Google Antigravity (app and CLI), with `trigger: always_on` frontmatter, written only when `~/.gemini` already exists | the installer, `aik update`, `aik init` |

The instructions of the nineteen skills are **not** installed globally. Each workspace carries its own copy under `.aik/skills/`, pinned to that workspace's engine version, because they run that workspace's scripts; Cursor does not scan that folder, so the routers are the only skills with those names, and they work from any folder. A skill folder under `~/.cursor/skills` is ours only if it holds just a `SKILL.md` carrying the `aik-global-skill` marker; install and `update` write and remove only such folders. Remote and cloud agents do not receive machine-wide skills (see the README).

**Claude Code.** The rule is also written to `~/.claude/rules/aik-professional-work.md`, but only when `~/.claude` already exists. Claude Code documents `~/.claude/rules/` as the place for user-level rules that apply to every project, and loads files there that have no `paths` frontmatter at launch (source: [Claude Code memory docs](https://code.claude.com/docs/en/memory), section "User-level rules"). The Claude copy is plain Markdown without Cursor's frontmatter.

### The four agent tools

The same rule text, with the same absolute path to the standard, is registered for four tools. Each location comes from that tool's own documentation:

| Tool | File | When aik writes it | Documentation |
|---|---|---|---|
| Cursor | `~/.cursor/rules/aik-professional-work.mdc`, `alwaysApply: true` | always (the folder is created) | [cursor.com/docs/context/rules](https://cursor.com/docs/context/rules) (documents the `alwaysApply` frontmatter; it describes project rules in `.cursor/rules`, not a `~/.cursor/rules` folder) |
| Claude Code | `~/.claude/rules/aik-professional-work.md`, no `paths` frontmatter | only when `~/.claude` exists | [code.claude.com/docs/en/memory](https://code.claude.com/docs/en/memory) |
| OpenAI Codex | `~/.codex/AGENTS.md` (`$CODEX_HOME` replaces `~/.codex`): one block between `<!-- aik-global-rule:begin professional-work -->` and `<!-- aik-global-rule:end -->` | only when the Codex home exists and no non-empty `AGENTS.override.md` is in it | [learn.chatgpt.com/docs/agent-configuration/agents-md](https://learn.chatgpt.com/docs/agent-configuration/agents-md) |
| Google Antigravity (app and CLI) | `~/.gemini/config/rules/aik-professional-work.md`, frontmatter `trigger: always_on` plus a `description` | only when `~/.gemini` exists (`config/rules` is created inside it) | [antigravity.google/docs/rules](https://antigravity.google/docs/rules/) |

aik never creates a Claude Code, Codex or Antigravity setup by itself, so a tool you do not use gets nothing. `aik update` and the installer say per tool what happened: installed, refreshed, already current, skipped (no folder for that tool), overridden, or left alone.

**Codex.** `AGENTS.md` is your own file, so aik writes only the marked block, appended last, and never touches anything outside it. It reads and writes the file as bytes: your text before and after the block stays exactly as you wrote it, whatever its encoding (UTF-8, a BOM, a stray Latin-1 byte), with CRLF or LF, with or without a final newline; the block itself uses the file's own line ending. Anything you type between the two markers is replaced on the next `aik update`. `remove` deletes only the block (and the one blank line install put before it); it deletes the file only when aik created it (it did not exist before install) and nothing else is in it, and one exception to byte-for-byte: a file that did not end in a newline gets one when the block is added, and keeps it after removal.

aik writes nothing, and says why, when:

- a non-empty `AGENTS.override.md` is in the Codex home (state `overridden`; one that cannot be read, for example a symlink loop, counts the same, with its own reason). Codex reads global guidance as `AGENTS.override.md` when that exists and is not empty, otherwise `AGENTS.md`, and uses only the first non-empty file, so the block would never load. `aik doctor` warns;
- the file would pass **24 KiB** with the block (state `too-large`, reported by `aik update`, `--check`, the installer and `aik doctor`). Codex stops adding instruction files once the combined size reaches `project_doc_max_bytes` (32 KiB by default), and the global file is read first, so a big `AGENTS.md` leaves no room for the project's own `AGENTS.md` files. The block is about 5 KB; 24 KiB keeps 8 KiB of headroom. Exactly 24 KiB is still written. Shorten the file and run `aik update`;
- `AGENTS.md` is a symlink or a hard link (a rewrite would silently unlink it), cannot be read, or has a begin or end marker that is unterminated, repeated, nested or not alone on its line. aik treats it as not its own, refuses to edit it and says so.

When the Codex home is inside a git repository (a dotfiles repository, for example), aik still writes and adds a note in its output that `AGENTS.md` may be committed with the block in it.

**Antigravity.** A file in `config/rules` must start with YAML frontmatter that declares a valid `trigger`; without one Antigravity silently discards it, so the file aik writes starts with `trigger: always_on`. The folder is scanned one level deep, so the file sits directly in it. `~/.gemini` is also the folder of Gemini CLI, which does not read `config/rules`: on a machine that has only Gemini CLI, aik still writes the file (it only checks that `~/.gemini` exists) and it sits unused. Antigravity's reading of it is per its documentation and not yet confirmed live.

**Not yet confirmed live.** The Claude Code, Codex and Antigravity locations and loading rules above are as those tools' own documentation states them (read on 2026-11-18). That Codex and Antigravity actually load the rule has not yet been confirmed on a machine. For Cursor, the `alwaysApply` frontmatter is documented but a global `~/.cursor/rules` folder is not described in the page above; aik has installed there since v0.16.0 and that was not re-verified here. To check any of them yourself, ask the tool to summarize its current instructions and look for "Professional work".

The rule is short; the standard, three playbooks (engineering documents, code review, design and build), the shared engineering checks and the sample document packs it points to stay in the engine at `~/.aik/engine/global/standards/professional-work/`, and the installed rule carries that absolute path. A rule file is ours only if it is a regular file carrying the `aik-global-rule` marker; install and `update` write only such files (or an absent one), a file that is not ours (including a symlink) is left alone and reported, and writes are atomic, so a second run changes nothing. `aik update --check` reports what it would write and writes nothing. Explicit instructions from you and a project's own rules (inside an aik workspace, its `AGENTS.md` and `WORKING-AGREEMENT.md`) win over the rule.

### `aik doctor` and the rule

`aik doctor` runs machine-level checks before it picks a workspace, so you still see rule rows when several workspaces live under one folder or on one machine. After the workspace checks (when a workspace is known), the summary line counts every row.

| Row | Meaning | Fix |
|---|---|---|
| **ok** — current for *tool* | Installed and identical to what `aik update` would write now | none |
| **warn** — out of date for *tool* | Yours but content differs from the current render | `aik update` |
| **warn** — not installed for *tool* | That tool's folder exists but the rule is absent | `aik update` |
| **info** — skipped for *tool* | That tool's home folder does not exist yet | start the tool once, then `aik update` |
| **warn** — foreign for *tool* | A file at the rule path has no aik marker (Codex: unreadable markers) | rename or remove it, then `aik update` |
| **warn** — overridden (Codex) | Non-empty `AGENTS.override.md` shadows `AGENTS.md` | empty or rename the override, then `aik update` |
| **warn** — too-large (Codex) | The block would pass 24 KiB | shorten `AGENTS.md`, then `aik update` |
| **FAIL** — cites a missing file | A playbook path in the engine or an installed rule does not exist on disk | `aik update` (reinstall the engine) |

The same doctor run also reports global Cursor commands (`/aik` and routers) and, when applicable, PATH and document libraries.

### Check that a chat follows the rule

Manual spot-check per tool (plain words; do this after `aik update` shows **current** for that tool in `aik doctor`):

**Cursor.** Open a new chat in any folder (not necessarily an aik workspace). Ask for a short code review of a tiny diff, or for one paragraph summarising a knowledge-base page you paste. In the transcript, confirm the agent read a playbook under `~/.aik/engine/global/standards/professional-work/playbooks/` (for a review, `code-review/playbook.md`; for documentation work, `knowledge-work/playbook.md`).

**Claude Code.** Start a new session in any folder. Ask the same kind of review or documentation question. Confirm it opened the matching playbook path under `~/.aik/engine/global/standards/professional-work/playbooks/` before answering.

**Codex.** In a new Codex chat, ask for a code review of a small diff. Confirm the reply shows it read `~/.aik/engine/global/standards/professional-work/playbooks/code-review/playbook.md` (or the path your installed `AGENTS.md` block cites).

**Antigravity.** Open a new Antigravity chat. Ask for a design note for a small new screen. Confirm it read `~/.aik/engine/global/standards/professional-work/playbooks/design-and-build/playbook.md` (or the cited path in your installed rule file).

## Removing it

```bash
aik uninstall --dry-run     # list what would be removed and what stays; changes nothing
aik uninstall               # asks at a terminal; `--yes` removes without asking
```

It removes the always-applied rule (only files and blocks that carry the aik marker), the `/aik` and `/aik-<verb>` Cursor commands that carry the aik marker (one of someone else's named `aik-something` stays), the `aik` command link that points at the installed engine, and the engine in `~/.aik/engine` with the update scratch files next to it. It **keeps** every workspace folder with its exports and outputs (aik never deletes a workspace folder), the record of workspaces (`~/.aik/workspaces.json`, `defaults.json`) and the code clones aik made (`~/.aik/repos`), so installing aik again finds everything; `aik uninstall --forget-records` also removes those records and clones. Without `--yes` and without a terminal it removes nothing and exits 1. It does not edit your shell startup file: it names the file that holds the installer's `# added by aik installer` line.

The same by hand:

```bash
node ~/.aik/engine/src/globalrules.mjs remove
rm -rf ~/.aik/engine "$(command -v aik)"
grep -l aik-global-skill ~/.cursor/skills/aik*/SKILL.md | xargs -n1 dirname | xargs rm -rf
rm -rf ~/.aik/repos && rm -f ~/.aik/workspaces.json ~/.aik/defaults.json && rmdir ~/.aik
```

The first line removes the rule files for Cursor, Claude Code and Antigravity, and only the marked block in Codex's `AGENTS.md`, each only if it carries the aik marker (it must run before the engine is deleted, and it alone removes the rule while keeping the rest). The third line removes `/aik` and the `/aik-<verb>` folders that carry the aik marker, and no other folder (one of someone else's named `aik-something` stays).

If the installer added a PATH line, delete the line and its `# added by aik installer` comment from the startup file (or delete `~/.config/fish/conf.d/aik.fish`).

Workspaces are ordinary folders and keep working: they carry everything they need, and upgrading them again needs an engine checkout (see the README).

## Without `curl`, or if the engine is private

Prefer **`bin/install`** (above): it clones or updates `~/aik`, then installs from that tree.

You can also clone and run `install.sh` directly (it still clones into `~/.aik/engine` unless `AIK_INSTALL_SOURCE` points at your clone):

```bash
git clone https://github.com/chauthehienp3c1/aik.git && AIK_INSTALL_SOURCE="$PWD/aik" bash aik/install.sh
```

For a private fork, use your fork's URL (`AIK_REPO_URL=... bash ~/aik/bin/install`), with `gh auth login` done first or git credentials configured.