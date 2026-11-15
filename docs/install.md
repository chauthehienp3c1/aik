# Installing atlas

```bash
curl -fsSL https://raw.githubusercontent.com/chauthehienp3c1/team-atlas/v0.6.0/install.sh | bash
```

Run it once per machine. It works on macOS, Linux and WSL. **Native Windows is not covered**: use WSL. It needs Node.js 18.17 or newer and git, and says plainly which is missing.

The release is in the URL (`v0.6.0`), so what you run is exactly the file at that tag, and it installs that same release. To read it first: `curl -fsSL <url> | less`. To see what it would do without doing it: `curl -fsSL <url> | bash -s -- --dry-run`.

## What it does

It prints this before doing anything:

```text
atlas installer
  release:   v0.6.0  (from https://github.com/chauthehienp3c1/team-atlas.git)

This will, and nothing else:
  1. put the engine in              ~/.atlas/engine   (a git checkout; no sudo)
  2. link the atlas command         ~/.local/bin/atlas -> ~/.atlas/engine/bin/atlas
  3. install the Cursor skill       ~/.cursor/skills/atlas/SKILL.md   (/atlas)
It does not edit your shell startup files and does not use sudo.
```

Then it does those three things, runs `atlas --version` to check, and prints the next step. If `~/.local/bin` is not on your PATH it prints the one line to add (`export PATH="$HOME/.local/bin:$PATH"`); it does not edit `~/.zshrc` or `~/.bashrc` for you.

Running it again is safe: it fetches releases, puts the engine at the release in the URL (or leaves a newer installed one alone and says so), and refreshes the link and the skill. Nothing else changes.

## What it refuses to do

It stops before changing anything, saying why, if:

- Node.js (18.17+) or git is missing, or the system is native Windows;
- an `atlas` command that is not this tool is already on the PATH (MongoDB Atlas and Ariga's `atlas` use the name), or `~/.local/bin/atlas` exists and is not a link to this engine. Set `ATLAS_BIN_DIR` to another folder that comes earlier on your PATH, or remove the other one;
- `~/.cursor/skills/atlas` exists and is not the atlas skill (it is ours only if it holds just a `SKILL.md` carrying the `atlas-global-skill` marker);
- `~/.atlas/engine` exists and is not a team-atlas checkout, or has local changes;
- the version, repository or a path it was given looks wrong.

## Choices

| To | Set |
|---|---|
| install another release | `ATLAS_VERSION=v0.4.1` before `bash`, or `bash -s -- --version v0.4.1` |
| put things elsewhere | `ATLAS_HOME` (default `~/.atlas`), `ATLAS_BIN_DIR` (default `~/.local/bin`); both absolute |
| use a fork | `ATLAS_REPO=owner/name`, or `ATLAS_REPO_URL=<any git URL>` |

The engine is fetched with plain `git clone` and no credentials. If that fails and the GitHub CLI (`gh`) is installed and logged in, it is tried once more with `gh`'s credentials, which is what a private fork needs. The script never reads or prints a token.

## Updating

```bash
atlas self-update            # moves ~/.atlas/engine to the latest release, refreshes the /atlas skill
atlas self-update --check    # only say whether a newer release exists
atlas self-update --to v0.4.1
```

It refuses if the installed engine has local changes. It only manages the engine in `~/.atlas/engine`; a clone you keep elsewhere you update with git. Updating the engine does **not** change any workspace: run `atlas upgrade <workspace folder>` in each one, review the diff and open a pull request. `atlas list` shows which workspaces are behind.

## What lives where

| Path | What | Written by |
|---|---|---|
| `~/.atlas/engine/` | the engine, a git checkout of a release | the installer, `atlas self-update` |
| `~/.atlas/workspaces.json` | name, team, folder and date of each workspace `atlas init` or `atlas add` recorded. Nothing else. | `atlas init`, `atlas add` |
| `~/.local/bin/atlas` | a symbolic link to `~/.atlas/engine/bin/atlas` | the installer |
| `~/.cursor/skills/atlas/SKILL.md` | the `/atlas` skill: explains atlas, finds or creates a workspace, says which folder to open | the installer, `atlas self-update` |

The nine `atlas-*` skills are **not** installed globally. Each workspace carries its own copy, pinned to that workspace's engine version, because they run that workspace's scripts. `/atlas` only gets you to the right folder.

## Removing it

```bash
rm -rf ~/.atlas/engine ~/.cursor/skills/atlas ~/.local/bin/atlas
rm -f ~/.atlas/workspaces.json && rmdir ~/.atlas
```

Workspaces are ordinary folders and keep working: they carry everything they need, and upgrading them again needs an engine checkout (see the README).

## Without `curl`, or if the engine is private

Clone the engine yourself and run the script from the clone; it still fetches its own copy into `~/.atlas/engine`:

```bash
git clone https://github.com/chauthehienp3c1/team-atlas.git && bash team-atlas/install.sh
```

For a private fork, use your fork's URL (`ATLAS_REPO=owner/name bash team-atlas/install.sh`), with `gh auth login` done first or git credentials configured.
