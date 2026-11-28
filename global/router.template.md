---
name: aik-{{verb}}
{{description_line}}
{{disable_line}}---
<!-- aik-global-skill: installed by aik install.sh and refreshed by `aik update`. Do not edit; changes are overwritten. -->

# aik {{verb}} (router)

This skill is installed once per machine, so `/aik-{{verb}}` works from any folder. It only finds the team workspace; the instructions for `{{verb}}` are the workspace's own copy, pinned to that workspace's engine version. Do the steps in order. Do not work from memory of what `{{verb}}` does.

**Hard rule:** run step 1 (`aik resolve --json --verb {{verb}}`) before any other `aik` command for this request. Until resolve reports `status` `ok`, run no other `aik` verb and no `node scripts/...` in a workspace. On `choose`, step 1b only; then resolve again with `--ws`. Prefix every `aik` command you run in the terminal with `AIK_AGENT=1` (aik also detects Cursor, Claude Code, Codex and Antigravity automatically).

## 1. Find the workspace

The person's **input** is whatever they typed after `/aik-{{verb}}`. Only its **first word** can name a workspace, and only as `@pebble`, `@pebble-aik`, `pebble:` or `--ws pebble` (the name after `--ws` is the second word). The name is bare: letters, digits, `-` and `_`, with no `/`, `.` or `@` inside. A workspace named that way is not part of the request: take it out. Everything else is the request and goes on untouched: a later `@word`, a git or web address (`git@github.com:org/name.git`, `https://github.com/org/name`), a Cursor mention of a file or folder such as `@api-gateway/README.md`, and a first word like `Note:` that is not a workspace (see `unknown-name` below).

A name matches a workspace by its registered name, that name without `-aik`, or its team name: the whole name, in any case, never a prefix (`pebble` and `pebble-aik` match `pebble-aik`; `peb` matches nothing). If Cursor turns `@pebble` into a mention of a folder, it arrives as a path: when that path is a workspace's own folder, it names that workspace (`--ws <that path>`); when it is a file or folder inside one, it is not a name but a place (`--from <that path>` below).

Run this in the terminal, from the folder this chat is open in:

```bash
AIK_AGENT=1 aik resolve --json --verb {{verb}}
```

- Add `--ws <name>` only when the input named a workspace.
- Add `--from <file>` with the path of a file the person has open or mentioned, if there is one: a workspace around that file wins over the folder.
- If the `aik` command is not found, say that this terminal has not picked up the aik install (open a new terminal, or run the installer again), and stop.

Read the JSON. `standards_dir` is the engine's professional-work folder when present; pass it through when you read the workspace skill (each skill names its playbook). If it is missing, the skill falls back to `AGENTS.md`.

`status` says what happened:

| status | Do |
|---|---|
| `ok` | Go to step 2. |
| `choose` | Step 1b. |
| `unknown-name`, `ambiguous-name` | Show `message` (it lists the choices) and stop. Exception: when the name came from the `pebble:` form, it may just be a word of the request; then run again without `--ws` and treat the whole input as the request. |
| `none` | Show `message` and stop. If the person has no workspace yet, they can type `/aik` to set one up. |

### 1b. More than one workspace fits

Show ONE question card (your client's structured question tool such as `AskQuestion`; if you have none, ask the same in plain text) with two questions:

1. Which workspace? One option per entry of `candidates`: `<name> (<team>), <path>, engine <engine_version>`. List those with `under_folder: true` first.
2. Remember it for this folder? Options: `No, just this time (Recommended)` and `Yes, remember it for <folder>`.

If they chose to remember, run `AIK_AGENT=1 aik use <name> --folder <folder>` (use `folder` from the JSON). Then run the command of step 1 again with `--ws <name>`.

## 2. Say which workspace

When `using_line` is not null, make it the first line of your reply, exactly as given. If `legacy_nested_skills` is not empty, say once that the workspace still has old skill folders in `.cursor/skills/` that can hide these commands, and that `aik update` fixes it. Do not run it.

## 3. Follow the workspace's skill

- `skill.file` is `null`: say `skill.message` and stop. Do nothing else.
- Otherwise read the file `skill.file` and follow it exactly, as if it were this skill, with the input (without the workspace token) as what the person typed. If `skill.message` is not null, say it once first: the workspace is on an older layout, and following its copy is fine for now.
- `workspace.path` is the working directory for every script and command (`cd <path> && node scripts/...`). Every relative path in the skill (`kb/`, `sources/`, `scripts/`, `.aik/`) is relative to the workspace. A link from the skill to a companion file next to it is relative to the skill's own folder.
- Who the person is (field and role) is inferred by the workspace skill from what they typed and from the material, and stated in one line so they can correct it. Do not ask for a role from a fixed list here, and never write a per-role reading-path file.
- When the skill hands over to another `/aik-<verb>`, read `<path>/.aik/skills/<verb>/SKILL.md` yourself and follow it the same way, in the same workspace. Do not resolve again.

## Rules

- One workspace per run. Never read or write a second workspace's knowledge base, and never mix two teams' material.
- Write nothing outside the resolved workspace, except the one thing its `AGENTS.md` allows (an ownership note in a registered repository the person chose).
- Never edit the workspace's engine files (`AGENTS.md`, `scripts/`, `templates/`, `.aik/skills/`, `.aik/docs/`).
- Never run `aik update` or `aik upgrade` for the person: tell them the command.
