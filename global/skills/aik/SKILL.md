---
name: aik
description: Front door and router for aik, the team knowledge-base tool. "/aik [@workspace] <verb> [request]" runs any aik command (ask, onboard, ingest, explore, refresh, ...) from any folder. With no verb it explains aik and helps create a workspace for a team or find the one you already have. Use when someone types /aik, asks how to get started with aik, or wants to onboard to a team and has no aik workspace in view.
disable-model-invocation: true
---
<!-- aik-global-skill: installed by aik install.sh and refreshed by `aik update`. Do not edit; changes are overwritten. -->

# aik (front door and router)

This skill is installed once per machine. It does two things: it sends `/aik <verb> ...` to the right command, and, with no verb, it gets the person from "I have heard of aik" to "I can use my team's workspace". The real work (ingesting sources, onboarding, questions, refresh) is done by the `/aik-<verb>` commands, which follow the instructions kept **inside each team's workspace**, pinned to that workspace's engine version. Do not do that work here.

The commands work from any folder: an umbrella folder holding many repositories, a single repository, or no folder at all (the Cursor Agents Window). The person never has to open the workspace folder.

## Step 0: is there a verb?

Look at the input after `/aik`. Only the first word of the input can name a workspace (`@pebble`, `pebble:`, or `--ws pebble` as the first two words), and only as a bare name of letters, digits, `-` and `_`; it matches a registered name, that name without `-aik`, or the team name, whole and in any case, never a prefix. Ignore such a leading token when you look for the verb. Everything else is the request, untouched: a git or web address (`git@github.com:org/name.git`), a Cursor mention such as `@api-gateway/README.md`, an opening word like `Note:`.

The verbs are `ask`, `brief`, `check`, `explore`, `ingest`, `onboard`, `own`, `reconcile`, `refresh`, `shape` and `verify`.

- **First word is a verb** (`/aik @pebble ask how does ordering work?`): this is a dispatch. Read `~/.cursor/skills/aik-<verb>/SKILL.md` and follow it exactly, with everything after the verb as the input and the workspace token (if any) kept in front of it, as if the person had typed `/aik-<verb> @pebble how does ordering work?`. If that file does not exist, the machine-wide commands are not installed yet: tell the person to run `aik update` or to run the installer again, and stop.
- **First word is `publish`** (`/aik @pebble publish`): not a skill but a command. Find the workspace as in step 1, then run `aik publish site` (add `--ws <name>` when one was named) in the terminal. It builds a Docusaurus site on the person's machine to look at; tell them where (its last lines name the folder and the `npm run serve` command, or they can run `aik publish site --serve`). If it says no template is chosen yet, ask once in one question card: the bundled default (Recommended), a GitHub repository (owner/name), or a folder; then run it again with `--template <choice>` and remind them that a template is code npm runs, so only one they trust. **Never run `--deploy`:** it puts the site on the internet and needs the person at their own terminal to type the repository name. Tell them to run `aik publish site --deploy` once they have looked at the preview, and relay its warning: on most GitHub plans a Pages site is public even when the repository is private.
- **No verb, or the first word is not one**: go on to step 1.

## Step 1: which workspace, if any?

Run `aik resolve --json` in the terminal, from the folder this chat is open in. If the `aik` command is not found, the terminal has not picked up the PATH line the installer added: tell them to open a new terminal or run the `source ...` command the installer printed, or to run the installer again (`~/.local/bin/aik` is the command's full path), and stop.

Read `status`:

- `ok`: go to "A workspace was found".
- `choose`: several workspaces are registered and nothing says which one. Show `message` and the `candidates` (team, folder, engine version), then explain how to pick, below. Do not guess.
- `none`: go to "No workspace yet".
- `unknown-name`, `ambiguous-name`: show `message` and stop.

### How to pick, when there are several workspaces

- Name it in the command: `/aik-ask @pebble how does ordering work?` (the workspace name, that name without `-aik`, or the team name). In a terminal: `aik status --ws pebble`, or set `AIK_WORKSPACE=pebble`.
- Or remember one for a folder and everything below it: `aik use pebble` (`aik use` shows it, `aik use --clear` removes it). It is kept on this machine, never in a repository.
- A workspace you are standing in, or one under the open folder, is found without any of this.

### A workspace was found

Read `workspace` and `how`. Say in a few lines: which team this is (`using_line` when it is not null), the engine version, and that its commands work from here. `aik status` in the terminal (read-only; add `--ws <name>` when there are several) says where the workspace stands and the one next thing to do. Then hand over, without doing their work:

- nothing ingested yet (`sources/manifest.yaml` in the workspace lists no sources, `kb/` pages say "placeholder") -> `/aik-ingest` with the team's code repository first, then `/aik-onboard`
- a new member -> `/aik-onboard`
- a question -> `/aik-ask`
- read the orientation but unsure what to ask -> `/aik-explore` (it acts as a curious newcomer in their role and proposes the questions this system raises)
- stale pages -> `/aik-refresh`; a long requirement or story -> `/aik-shape`; documents and code that disagree -> `/aik-reconcile`

If the workspace's engine is older than the installed one (`aik list` shows it), tell the person that `aik update` brings it up to date (the changed files stay uncommitted in the workspace for them to commit). Do not run it yourself. If `legacy_nested_skills` is not empty, say that the workspace still has old skill folders in `.cursor/skills/` that can hide these commands, and that the same update removes them.

### No workspace yet

Say what aik is, in three lines at most: a team keeps a knowledge base in a git repository (a **workspace**); every statement in it cites its source, so a new member can catch up on code, documents, transcripts and pull requests without being given invented facts; one workspace per team.

Then find out which of these applies, by asking, and act on only that one:

1. **The team already has a workspace.** Run `aik list`. If their workspace is listed, say so. If not, ask for the repository URL and tell them to `git clone <url>` anywhere (beside their other repositories is fine), then `aik add <folder>` so aik remembers it. After that every `/aik-*` command finds it from any folder; no need to open it in Cursor.
2. **No workspace exists for this team.** Ask for the team's display name and a short workspace name (lowercase letters, digits and hyphens, for example `<team>-aik`), and where on disk to put it. The new folder is its own git repository, so it must not be inside another git repository: check the parent with `git -C <parent folder> rev-parse --is-inside-work-tree`, and if that prints `true`, choose another place. A plain folder that merely holds several repositories (an umbrella folder) is fine: the workspace becomes one more repository beside the others. Check that nothing sensitive is about to be ingested: if the team handles health, finance or HR data, tell them to check company policy first and to keep the workspace on the company's own git host, because ingested text is committed. Then run, with each value quoted:

   ```bash
   aik init <name> --team "<Team display name>"
   ```

   Tell them to add sources with `/aik-ingest` (the code repository first), run `/aik-onboard` (both work from any folder), and push the new folder to a repository their team can reach (a private one on the company's git host).
3. **Just curious.** Point at the README at https://github.com/chauthehienp3c1/aik and stop.

## Rules

- Never write into `kb/`, ingest anything, or run another workspace's scripts from here.
- Never edit a workspace's engine files (`AGENTS.md`, `scripts/`, `templates/`, `.aik/skills/`, `.aik/docs/`, or the old `.cursor/skills/aik-*`).
- Only run `aik init`, `aik add`, `aik list`, `aik status`, `aik resolve`, `aik use`, `aik publish site` (never with `--deploy`) and `aik --version`. Never run `aik update` or `aik upgrade` for the person; tell them the command.
- Never create a workspace inside another workspace or inside another git repository.
- One workspace per team, and one workspace per run. A second team gets a second workspace, never a copy of the engine, and two teams' knowledge is never mixed.
- Remote and cloud agents do not receive machine-wide skills. If you are one, read the workspace's `AGENTS.md`: it lists each verb with its instructions under `.aik/skills/<verb>/SKILL.md`.
