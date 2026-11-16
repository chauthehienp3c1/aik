---
name: aik
description: Front door and router for aik, the team knowledge-base tool. "/aik [@workspace] <verb> [request]" runs any aik command (ask, onboard, ingest, explore, refresh, ...) from any folder. With no verb it explains aik and helps create a workspace for a team or find the one you already have. Use when someone types /aik, asks how to get started with aik, or wants to onboard to a team and has no aik workspace in view.
disable-model-invocation: true
---
<!-- aik-global-skill: installed by aik install.sh and refreshed by `aik update`. Do not edit; changes are overwritten. -->

# aik (front door and router)

This skill is installed once per machine. It does two things: it sends `/aik <verb> ...` to the right command, and, with no verb, it gets the person from "I have heard of aik" to "I can use my team's workspace". The real work (ingesting sources, onboarding, questions, refresh) is done by the `/aik-<verb>` commands, which follow the instructions kept **inside each team's workspace**, pinned to that workspace's engine version. Do not do that work here.

The commands work from any folder: an umbrella folder holding many repositories, a single repository, or no folder at all (the Cursor Agents Window). The person never has to open the workspace folder.

**Hard rule for agents:** run `aik resolve --json` (step 1) before any other `aik` command. On `choose`, show one `AskQuestion` card (same pattern as the `/aik-<verb>` routers, step 1b), then continue with `--ws <picked>`. Prefix every `aik` command you run with `AIK_AGENT=1`.

## Step 0: is there a verb?

Look at the input after `/aik`. Only the first word of the input can name a workspace (`@pebble`, `pebble:`, or `--ws pebble` as the first two words), and only as a bare name of letters, digits, `-` and `_`; it matches a registered name, that name without `-aik`, or the team name, whole and in any case, never a prefix. Ignore such a leading token when you look for the verb. Everything else is the request, untouched: a git or web address (`git@github.com:org/name.git`), a Cursor mention such as `@api-gateway/README.md`, an opening word like `Note:`.

The verbs are `ask`, `brief`, `check`, `explore`, `ingest`, `learn`, `onboard`, `own`, `publish`, `reconcile`, `refresh`, `shape` and `verify`.

- **First word is a verb** (`/aik @pebble ask how does ordering work?`): this is a dispatch. Read `~/.cursor/skills/aik-<verb>/SKILL.md` and follow it exactly, with everything after the verb as the input and the workspace token (if any) kept in front of it, as if the person had typed `/aik-<verb> @pebble how does ordering work?`. If that file does not exist, the machine-wide commands are not installed yet: tell the person to run `aik update` or to run the installer again, and stop.
- **No verb, or the first word is not one**: go on to step 1.

## Step 1: which workspace, if any?

Run `AIK_AGENT=1 aik resolve --json` in the terminal, from the folder this chat is open in. If the `aik` command is not found, the terminal has not picked up the PATH line the installer added: tell them to open a new terminal or run the `source ...` command the installer printed, or to run the installer again (`~/.local/bin/aik` is the command's full path), and stop.

Read `status`:

- `ok`: go to "A workspace was found".
- `choose`: more than one workspace could apply, or you are in an umbrella folder that holds workspaces but nothing names which one. Show ONE `AskQuestion` card with one option per `candidates` entry (`<name> (<team>), <path>, engine <engine_version>`, those with `under_folder: true` first), plus whether to remember for `folder` (`No, just this time (Recommended)` / `Yes, remember it for <folder>`). If they chose to remember, run `AIK_AGENT=1 aik use <name> --folder <folder>`, then `AIK_AGENT=1 aik resolve --json --ws <name>`. Do not guess and do not run another verb until `ok`.
- `none`: go to "No workspace yet".
- `unknown-name`, `ambiguous-name`: show `message` and stop.

### How to pick, when there are several workspaces

- Name it in the command: `/aik-ask @pebble how does ordering work?` (the workspace name, that name without `-aik`, or the team name). In a terminal: `aik status --ws pebble`, or set `AIK_WORKSPACE=pebble`.
- Or remember one for a folder and everything below it: `aik use pebble` (`aik use` shows it, `aik use --clear` removes it). It is kept on this machine, never in a repository.
- A workspace you are standing in is found without any of this. From an umbrella folder that holds one or more workspaces, `aik resolve` always asks (`choose`) unless you named one or saved a default with `aik use`.

### A workspace was found

Read `workspace` and `how`. Say in a few lines: which team this is (`using_line` when it is not null), the engine version, and that its commands work from here. `aik status` in the terminal (read-only; add `--ws <name>` when there are several) says where the workspace stands and the one next thing to do. Then hand over, without doing their work:

- nothing ingested yet (`sources/manifest.yaml` in the workspace lists no sources, `kb/` pages say "placeholder") -> `/aik-ingest` with the team's code repository first, then `/aik-onboard`
- a new member -> `/aik-onboard`; service pages from static code -> `/aik-learn`
- a question -> `/aik-ask`
- read the orientation but unsure what to ask -> `/aik-explore` (it acts as a curious newcomer in their role and proposes the questions this system raises)
- stale pages -> `/aik-refresh`; put the knowledge base on a website to look at -> `/aik-publish` (it builds a preview; deploying is the person's own step); a long requirement or story -> `/aik-shape`; documents and code that disagree -> `/aik-reconcile`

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
- Only run `aik init`, `aik add`, `aik list`, `aik status`, `aik resolve`, `aik use` and `aik --version`. Never run `aik update` or `aik upgrade` for the person; tell them the command.
- Never create a workspace inside another workspace or inside another git repository.
- One workspace per team, and one workspace per run. A second team gets a second workspace, never a copy of the engine, and two teams' knowledge is never mixed.
- Remote and cloud agents do not receive machine-wide skills. If you are one, read the workspace's `AGENTS.md`: it lists each verb with its instructions under `.aik/skills/<verb>/SKILL.md`.
