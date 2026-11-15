---
name: aik
description: Front door for aik, the team knowledge-base tool. Explains what aik is, helps create a workspace for a team or find the one you already have, and says which folder to open in Cursor. Use when someone types /aik, asks how to get started with aik, or wants to onboard to a team and has no aik workspace open.
disable-model-invocation: true
---
<!-- aik-global-skill: installed by aik install.sh and refreshed by `aik self-update`. Do not edit; changes are overwritten. -->

# aik (front door)

This skill is installed once per machine. It does one thing: get the person from "I have heard of aik" to "I have a team workspace open in Cursor". The real work (ingesting sources, onboarding, questions, refresh) is done by the `/aik-*` skills that live **inside each team's workspace**, pinned to that workspace's engine version. Do not do that work here.

## Step 1: Where are we?

Look at the open folder. It is an **aik workspace** if it contains `aik.config.yaml` and `.aik/engine.lock.json`.

### Inside a workspace

Read `aik.config.yaml` (`team`, `engine_version`) and say, in a few lines: which team this is, and that the workspace has its own skills. If `aik` is on the PATH, `aik status` (read-only) tells them where the workspace stands and the one next thing to do. Then hand over, without doing their work:

- nothing ingested yet (`sources/manifest.yaml` lists no sources, `kb/` pages say "placeholder") -> `/aik-ingest` with the team's code repository first, then `/aik-onboard`
- a new member -> `/aik-onboard`
- a question -> `/aik-ask`
- read the orientation but unsure what to ask -> `/aik-explore` (it acts as a curious newcomer in their role and proposes the questions this system raises)
- stale pages -> `/aik-refresh`; a long requirement or story -> `/aik-shape`; documents and code that disagree -> `/aik-reconcile`

If `aik` is on the PATH, run `aik list`: if this workspace's engine is older than the installed one, tell the person that `aik upgrade .` followed by a pull request brings it up to date. Do not run it yourself.
If the workspace's `/aik-*` commands do not appear, the folder may not be the Cursor workspace root: ask them to open this exact folder.

### Not in a workspace

Say what aik is, in three lines at most: a team keeps a knowledge base in a git repository (a **workspace**); every statement in it cites its source, so a new member can catch up on code, documents, transcripts and pull requests without being given invented facts; one workspace per team.

Then find out which of these applies, by asking, and act on only that one:

1. **The team already has a workspace.** Run `aik list` (if `aik` is not found, the terminal has not picked up the PATH line the installer added: tell them to open a new terminal or run the `source ...` command the installer printed, or to re-run the installer; `~/.local/bin/aik` is the command's full path). If their workspace is listed, give its folder. If not, ask for the repository URL and tell them to `git clone <url>`, then `aik add <folder>` so it is remembered. Either way: **open that folder in Cursor** (File > Open Folder) and run `/aik-onboard` there.
2. **No workspace exists for this team.** Ask for the team's display name and a short workspace name (lowercase letters, digits and hyphens, for example `<team>-aik`), and where on disk to put it (not inside another git repository). Check that nothing sensitive is about to be ingested: if the team handles health, finance or HR data, tell them to check company policy first and to keep the workspace on the company's own git host, because ingested text is committed. Then run, with each value quoted:

   ```bash
   aik init <name> --team "<Team display name>"
   ```

   Tell them to open the new folder in Cursor, add sources with `/aik-ingest` (the code repository first), run `/aik-onboard`, and push the folder to a repository their team can reach (a private one on the company's git host).
3. **Just curious.** Point at the README at https://github.com/chauthehienp3c1/aik and stop.

## Rules

- Never write into `kb/`, ingest anything, or run another workspace's scripts from here.
- Never edit a workspace's engine files (`AGENTS.md`, `.cursor/skills/aik-*`, `scripts/`, `templates/`, `.aik/`).
- Only run `aik init`, `aik add`, `aik list`, `aik status` and `aik --version`. Never run `aik upgrade` or `aik self-update` for the person; tell them the command.
- Never create a workspace inside another workspace or inside an unrelated git repository.
- One workspace per team. A second team gets a second workspace, never a copy of the engine.
