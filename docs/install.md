# Installing aik

```bash
curl -fsSL https://raw.githubusercontent.com/chauthehienp3c1/aik/v0.9.2/install.sh | bash
```

Run it once per machine. It works on macOS, Linux and WSL. **Native Windows is not covered**: use WSL. It needs Node.js 18.17 or newer and git, and says plainly which is missing.

The release is in the URL (`v0.9.2`), so what you run is exactly the file at that tag, and it installs that same release. To read it first: `curl -fsSL <url> | less`. To see what it would do without doing it: `curl -fsSL <url> | bash -s -- --dry-run`.

## What it does

It prints this before doing anything:

```text
aik installer
  release:   v0.9.2  (from https://github.com/chauthehienp3c1/aik.git)

This will, and nothing else:
  1. put the engine in              ~/.aik/engine   (a git checkout; no sudo)
  2. link the aik command           /opt/homebrew/bin/aik -> ~/.aik/engine/bin/aik
     (/opt/homebrew/bin: already on your PATH and writable by you)
  3. install the Cursor skill       ~/.cursor/skills/aik/SKILL.md   (/aik)
/opt/homebrew/bin is already on your PATH, so no shell startup file is edited. Nothing uses sudo.
```

Then it does those three things, runs `aik --version` to check, and ends with either `aik is ready` or exactly one command to run in the current terminal.

## Why `aik` works right after installing

`curl ... | bash` runs in a child process and cannot change the `PATH` of the terminal you typed it in, so the installer picks the command's folder to avoid needing that:

1. **A folder already on your PATH that you can write to** (no `sudo`): the first of `/opt/homebrew/bin`, `/usr/local/bin`, `~/bin`, `~/.local/bin`. Then `aik` works at once in this terminal and nothing else is edited.
2. **Otherwise `~/.local/bin`**, plus one line added to your shell's startup file, marked `# added by aik installer`: `~/.zshrc` (zsh), `~/.bash_profile` on macOS or `~/.bashrc` on Linux (bash), `~/.config/fish/conf.d/aik.fish` (fish), `~/.profile` (sh, dash, ksh). It is added once, and a line you already have for that folder is left as it is. For any other shell it prints the line to add. The installer then starts a new shell of your kind to check, and tells you the one command that makes the current terminal pick it up, for example `source ~/.zshrc`. New terminals need nothing.

To stop it editing startup files, set `AIK_NO_MODIFY_PATH=1`: it then prints the line to add instead. `aik self-update` repairs a missing line (and `--check` only reports it), and `aik doctor` warns, with the fix, when the installed command is not on your PATH.

Running it again is safe: it fetches releases, puts the engine at the release in the URL (or leaves a newer installed one alone and says so), and refreshes the link and the skill. Nothing else changes.

## What it refuses to do

It stops before changing anything, saying why, if:

- Node.js (18.17+) or git is missing, or the system is native Windows;
- an `aik` command that is not this tool is already on the PATH (another tool that uses the name), or the chosen folder already holds an `aik` that is not a link to this engine. Set `AIK_BIN_DIR` to another folder that comes earlier on your PATH, or remove the other one;
- `~/.cursor/skills/aik` exists and is not the aik skill (it is ours only if it holds just a `SKILL.md` carrying the `aik-global-skill` marker);
- `~/.aik/engine` exists and is not an aik checkout, or has local changes;
- the version, repository or a path it was given looks wrong.

## Choices

| To | Set |
|---|---|
| install another release | `AIK_VERSION=v0.4.1` before `bash`, or `bash -s -- --version v0.4.1` |
| put things elsewhere | `AIK_HOME` (default `~/.aik`); `AIK_BIN_DIR` (use exactly this folder for the command; default: chosen as above); both absolute |
| change the folders tried | `AIK_BIN_CANDIDATES=/some/dir:/other/dir` (colon-separated, absolute; replaces the default list) |
| never edit shell startup files | `AIK_NO_MODIFY_PATH=1` |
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
| `aik` in a PATH folder (above) | a symbolic link to `~/.aik/engine/bin/aik` | the installer |
| one marked line in your shell startup file | only when no PATH folder was writable (above) | the installer, `aik self-update` |
| `~/.cursor/skills/aik/SKILL.md` | the `/aik` skill: explains aik, finds or creates a workspace, says which folder to open | the installer, `aik self-update` |

The ten `aik-*` skills are **not** installed globally. Each workspace carries its own copy, pinned to that workspace's engine version, because they run that workspace's scripts. `/aik` only gets you to the right folder.

## Removing it

```bash
rm -rf ~/.aik/engine ~/.cursor/skills/aik "$(command -v aik)"
rm -f ~/.aik/workspaces.json && rmdir ~/.aik
```

If the installer added a PATH line, delete the line and its `# added by aik installer` comment from the startup file (or delete `~/.config/fish/conf.d/aik.fish`).

Workspaces are ordinary folders and keep working: they carry everything they need, and upgrading them again needs an engine checkout (see the README).

## Without `curl`, or if the engine is private

Clone the engine yourself and run the script from the clone; it still fetches its own copy into `~/.aik/engine`:

```bash
git clone https://github.com/chauthehienp3c1/aik.git && bash aik/install.sh
```

For a private fork, use your fork's URL (`AIK_REPO=owner/name bash aik/install.sh`), with `gh auth login` done first or git credentials configured.
