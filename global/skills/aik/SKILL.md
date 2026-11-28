---
name: aik
description: Front door for aik — plain sentences map to seven everyday words (add, learn, ask, prepare, check, handover, share) and the workspace skills behind them. Use when someone types /aik, asks what to do next, or needs a team knowledge workspace from any folder.
disable-model-invocation: true
---
<!-- aik-global-skill: installed by aik install.sh and refreshed by `aik update`. Do not edit; changes are overwritten. -->

# aik (smart front door)

This skill is installed once per machine. It routes plain language to the right `/aik-<verb>` command (`~/.cursor/skills/aik-<verb>/SKILL.md` in Cursor, `~/.claude/skills/` in Claude Code, `~/.agents/skills/` in Codex, `~/.gemini/config/skills/` in Google Antigravity). The real work lives in each team's workspace under `.aik/skills/`, pinned to that workspace's engine version. The commands work from any folder, including the Cursor Agents Window, Claude Code, Codex and Antigravity.

**Hard rule for agents:** run `AIK_AGENT=1 aik resolve --json` before any other `aik` command. On `choose`, show one `AskQuestion` card (step 1b; or a numbered list in plain text if your client has no question card), then continue with `--ws <picked>`. Never run `aik update` or `aik upgrade` for the person.

## Step 0: plain input

Run `AIK_AGENT=1 aik resolve --json --intent "<the person's sentence>"` when they typed a sentence (not only `/aik` alone). Read `intent`:

| `intent.confidence` | `intent.write` | Do |
|---|---|---|
| `high` and not `write` | false | Dispatch to `/aik-<intent.action>` and name the action in the first line. |
| `high` and `write` | true | Confirm first: workspace (from resolve), target and visibility; then dispatch after they agree. |
| `choose` | — | ONE card with `intent.guesses` (top two) plus the full seven-word list. |
| reserved `review` | — | Say review is terminal-only (run review at a terminal); do not dispatch. |

Legacy first words (`ingest`, `onboard`, `shape`, …) still dispatch to `/aik-<verb>` the same way as before (example: `/aik @pebble ask how does ordering work?` → `/aik-ask` with the same request).

Optional workspace prefix: look at the input after `/aik`. Only the first word of the input can name a workspace (`@pebble`, `pebble:`, or `--ws pebble` as the first two words), and only as a bare name of letters, digits, `-` and `_`; it matches a registered name, that name without `-aik`, or the team name, whole and in any case, never a prefix. Strip such a leading token before intent and dispatch. Everything else is the request, untouched: a git or web address (`git@github.com:org/name.git`), a Cursor mention such as `@api-gateway/README.md`, an opening word like `Note:`.

### Seven words (everyday)

| Word | Meaning |
|---|---|
| **add** | bring material into the knowledge base |
| **learn** | menu — orient, explore questions, or document code |
| **ask** | plain question with citations (default when unsure) |
| **prepare** | menu — shorten material or brief to start |
| **check** | menu — compare a change, verify a page, refresh stale pages, or list disagreements |
| **handover** | explain and sign what you hand over (terminal sign); **hidden** when `knowledge.audience` is `individual` |
| **share** | preview or publish a one-way copy |

**`/aik` alone:** run resolve; print `using_line` when present; show a short status line from `aik status --ws` when ok; then show the everyday-word card from `resolve.knowledge.everyday_words` when present, else all seven words (Recommended: **ask**). Do not offer **handover** for individual workspaces.

## Step 1: which workspace

Same as before: `AIK_AGENT=1 aik resolve --json` from the chat folder. Handle `ok`, `choose`, `none`, `unknown-name`, `ambiguous-name`. On `choose`, ONE `AskQuestion` card with candidates and remember choice; then `aik use` if they asked to remember.

Read `standards_dir` from the JSON when present; workspace skills name which playbook under it to read.

### A workspace was found

Hand off by situation (ingest/add first, learn/onboard for new members, ask for questions, explore when stuck, check/refresh when stale, share for preview). Use the seven words in chat; use `/aik-<verb>` in instructions. Do not ask which role the person has from a fixed list: the workspace skill infers their field and role from what they typed and from the material, and states it in one line so they can correct it.

### No workspace yet

Same three paths as before: existing clone (`aik list`, `aik add`), new team (`aik init` in a folder that **must not be inside another git repository** — check with `git -C <parent> rev-parse --is-inside-work-tree`; an umbrella folder beside other repos is fine; umbrella folder) is fine), or curious (README link).

## Rules

- Never write into `kb/` or run workspace scripts from here.
- Never edit engine files in a workspace.
- Only run `aik init`, `aik add`, `aik list`, `aik status`, `aik resolve`, `aik use`, `aik --version` (and read-only resolve `--intent`). Never run `aik update` or `aik upgrade` for the person.
- One workspace per run. Remote and cloud agents do not receive machine-wide skills: read workspace `AGENTS.md` for `.aik/skills/<verb>/SKILL.md` paths. Prefix with `@pebble`, set `AIK_WORKSPACE=pebble`, or run `aik use` when several workspaces apply; `aik use` remembers a default per folder. Never create a workspace inside another workspace or inside another git repository.