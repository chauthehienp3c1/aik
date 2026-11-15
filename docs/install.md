# Installing aik

```bash
curl -fsSL https://raw.githubusercontent.com/chauthehienp3c1/team-aik/v0.9.0/install.sh | bash
```

Run it once per machine. It works on macOS, Linux and WSL. **Native Windows is not covered**: use WSL. It needs Node.js 18.17 or newer and git, and says plainly which is missing.

The release is in the URL (`v0.9.0`), so what you run is exactly the file at that tag, and it installs that same release. To read it first: `curl -fsSL <url> | less`. To see what it would do without doing it: `curl -fsSL <url> | bash -s -- --dry-run`.

## What it does

It prints this before doing anything:

```text
aik installer
  release:   v0.9.0  (from https://github.com/chauthehienp3c1/team-aik.git)

This will, and nothing else:
  1. put the engine in              ~/.aik/engine   (a git checkout; no sudo)
  2. link the aik command         ~/.local/bin/aik -> ~/.aik/engine/bin/aik
  3. install the Cursor skill       ~/.cursor/skills/aik/SKILL.md   (/aik)
It does not edit your shell startup files and does not use sudo.
```

Then it does those three things, runs `aik --version` to check, and prints the next step. If `~/.local/bin` is not on your PATH it prints the one line to add (`export PATH="$HOME/.local/bin:$PATH"`); it does not edit `~/.zshrc` or `~/.bashrc` for you.

Running it again is safe: it fetches releases, puts the engine at the release in the URL (or leaves a newer installed one alone and says so), and refreshes the link and the skill. Nothing else changes.

## What it refuses to do

It stops before changing anything, saying why, if:

- Node.js (18.17+) or git is missing, or the system is native Windows;
- an `aik` command that is not this tool is already on the PATH (another tool that uses the name), or `~/.local/bin/aik` exists and is not a link to this engine. Set `AIK_BIN_DIR` to another folder that comes earlier on your PATH, or remove the other one;
- `~/.cursor/skills/aik` exists and is not the aik skill (it is ours only if it holds just a `SKILL.md` carrying the `aik-global-skill` marker);
- `~/.aik/engine` exists and is not a team-aik checkout, or has local changes;
- the version, repository or a path it was given looks wrong.

## Choices

| To | Set |
|---|---|
| install another release | `AIK_VERSION=v0.4.1` before `bash`, or `bash -s -- --version v0.4.1` |
| put things elsewhere | `AIK_HOME` (default `~/.aik`), `AIK_BIN_DIR` (default `~/.local/bin`); both absolute |
| use a fork | `AIK_REPO=owner/name`, or `AIK_REPO_URL=<any git URL>` |

The engine is fetched with plain `git clone` and no credentials. If that fails and the GitHub CLI (`gh`) is installed and logged in, it is tried once more with `gh`'s credentials, which is what a private fork needs. The script never reads or prints a token.

## Updating

```bash
aik self-update            # moves ~/.aik/engine to the latest release, refreshes the /aik skill
aik self-update --check    # only say whether a newer release exists
aik self-update --to v0.4.1
```

It refuses if the installed engine has local changes. It only manages the engine in `~/.aik/engine`; a clone you keep elsewhere you update with git. Updating the engine does **not** change any workspace: run `aik upgrade <workspace folder>` in each one, review the diff and open a pull request. `aik list` shows which workspaces are behind.

## What lives where

| Path | What | Written by |
|---|---|---|
| `~/.aik/engine/` | the engine, a git checkout of a release | the installer, `aik self-update` |
| `~/.aik/workspaces.json` | name, team, folder and date of each workspace `aik init` or `aik add` recorded. Nothing else. | `aik init`, `aik add` |
| `~/.local/bin/aik` | a symbolic link to `~/.aik/engine/bin/aik` | the installer |
| `~/.cursor/skills/aik/SKILL.md` | the `/aik` skill: explains aik, finds or creates a workspace, says which folder to open | the installer, `aik self-update` |

The ten `aik-*` skills are **not** installed globally. Each workspace carries its own copy, pinned to that workspace's engine version, because they run that workspace's scripts. `/aik` only gets you to the right folder.

## Removing it

```bash
rm -rf ~/.aik/engine ~/.cursor/skills/aik ~/.local/bin/aik
rm -f ~/.aik/workspaces.json && rmdir ~/.aik
```

Workspaces are ordinary folders and keep working: they carry everything they need, and upgrading them again needs an engine checkout (see the README).

## Without `curl`, or if the engine is private

Clone the engine yourself and run the script from the clone; it still fetches its own copy into `~/.aik/engine`:

```bash
git clone https://github.com/chauthehienp3c1/team-aik.git && bash team-aik/install.sh
```

For a private fork, use your fork's URL (`AIK_REPO=owner/name bash team-aik/install.sh`), with `gh auth login` done first or git credentials configured.
