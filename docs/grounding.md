# Grounding: what is checked, by whom, and what still gets through

**Nobody can guarantee that a language model never states something untrue, and this project does not claim to.** What 0.2.0 does is change the default from "the agent is asked to be careful" to three layers, each catching what the one before cannot, with the status of every page visible to the reader:

1. **A script** (`lint-kb`, on every pull request) refuses statements that have no checkable source, or whose citation points at something that is not there.
2. **A second agent** (`/aik-verify`) that has seen only the page and the cited text judges whether each statement and each diagram element is actually supported.
3. **A person** (a teammate running `node scripts/review.mjs`) reads the page, spot-checks it, and the page then says who and when.

A reader sees which of these a page has had in the one short line under its title (for example `Draft · agent-checked 19 Nov 2026 · source 01117ba`) and in the index. An agent drafting a page never sets the third one.

## The rule the agents follow

A page contains only what a registered source states, with a citation. Not the agent's reasoning, not what systems like this usually do, not a summary of its impressions. If the sources do not say it, the agent says so, and adds a question to `kb/open-questions.md` with a person to ask. Chat answers follow the same rule; general background (what a message queue is) is allowed only when marked as such and kept out of statements about the team's system. If nothing is registered, the skills write no page at all (`doctor --require-sources` is the gate). The full text is in `engine/AGENTS.md` ("Grounding").

**Strict inference mode is on by default** (`grounding.inference: forbid` in `aik.config.yaml`). A conclusion the agent drew rather than read ("it looks like X because of Y") cannot be a page statement; it becomes a question ("it looks like X because of Y; confirm with Z"). `label` mode allows statements labelled "Inferred", each still citing what it rests on. The linter enforces whichever mode is set.

## How pages are written

Grounding says what may be stated. A separate standard says how: every skill that writes a page follows [Write as an expert practitioner](../global/standards/professional-work/playbooks/knowledge-work/playbook.md) (section 12 of the knowledge-work playbook). The writer adopts the vocabulary, priorities and judgment of an experienced practitioner of the field the material belongs to, and chooses what a page contains from what its reader needs (a newcomer catching up, a member looking something up) rather than filling a template: overview, workflow and reference are common patterns, not required sections or a required order, and a focused lookup page may hold only the reference. The representation is the one that field uses (an annotated source tree for code layout, a flow for a process, a ledger or a control matrix where the material is that), chosen from the sources. In derived prose, tables and diagrams, what was not found is left out; explicit `unknown`, conflict and coverage status stays in inventories, review metadata and open questions, where uncertainty itself is the content. Process talk ("the cited lines say", "at commit X") stays out of the prose because provenance is the footnote. Where the standard and the grounding rules disagree, grounding wins.

The linter enforces the part a script can: `placeholder-content` (an error) flags a table cell or list item whose whole plain text is "not found" (also "not found in repo"), "unknown", "none shown", "no data", "N/A", "TBD" or a lone dash, and a heading with nothing under it. A value in code (`None`) or a lone "None" is a value, not an absence, and is not flagged; `kb/open-questions.md` and pages with front matter `kind: reference` (inventories that record what is unknown) are not checked. `/aik-verify` checks the rest: it sends a page back to its writer when the prose has process talk, and removes whatever a deleted statement leaves hollow (a row, a list, a heading) instead of putting "not found" in its place. A cited absence ("the service has no authentication") is a sentence, not a cell, and is allowed where a reader would otherwise assume the opposite.

## Citation format

A statement ends with a footnote marker; the definitions sit under `## Evidence`:

```markdown
`charge` retries the provider call once after a transient error. [^1]

In the 3 Sep sync, Ada Example said the display app used to crash on Fridays. [^2]

## Evidence

[^1]: [pebble-api@2d462c2] src/payments/charge.ts:2-9
[^2]: [kitchen-sync-2026-09-03] @00:00:10 "Because the display app used to crash during the Friday rush and we lost tickets."
```

| Source | Form | Resolved by the script |
|---|---|---|
| Code | `[source-id@commit] path:first-last` | commit equals the page's `verified_at.commit` **or** that repo's snapshot commit in `sources/manifest.yaml`; with a clone registered: commit and file exist, lines in range |
| Document, PDF | `[source-id] L12-14 "quote"` | lines of the normalized file exist; the quote appears verbatim there |
| Transcript | `[source-id] @00:12:31 "quote"` | a turn starts at that time; the quote is in it |
| Pull request | `[source-id] #123 "quote"` | the PR is in the normalized file; the quote is in it |
| Git history | `[repo-id] L51-52 "quote"` (the repo snapshot's commit list) | as for documents |

Quotes are at least 20 characters (except when the quote is the **entire trimmed text** of a single cited line — e.g. `EXPOSE 8080`), compared after collapsing whitespace, and may use `...` between fragments (in order). Use `node scripts/search.mjs` to locate a path, then `node scripts/cite.mjs show|find|code` for exact lines and quotes; never write a line number or quote from memory.

## What each layer checks

| | The script | The second agent | The person |
|---|---|---|---|
| Every unit of the page has a citation | **Yes**, mechanically | reads each one | - |
| The citation points at something real (file, lines, time, PR, commit) | **Yes** (code only where a clone is registered; in CI it is reported as *unchecked*) | - | - |
| The quote is word for word in the cited place, and the normalized file was not edited after ingest | **Yes** | - | - |
| The cited text **supports** the sentence (number, direction, scope, condition, cause, "can" vs "does", report vs fact) | **No** | **Yes**, per statement | spot-check |
| Every diagram box and arrow is backed | names appear in a cited statement | **Yes**: box exists, arrow's direction and meaning backed | spot-check |
| No inference presented as a team fact | **Partly**: labelled inferences, `evidence: inferred`, hedge words; unlabelled reasoning is invisible to it | **Yes**: judged against the text; in strict mode an inference is "not supported" | spot-check |
| The source itself is right | No | No (told the trust tier, and to treat AI/undated documents as claims) | **Yes**, if they know the system; `kb/doc-vs-code.md` records what code contradicts |
| Nothing important is left out | No | No | Only if they notice |
| Who confirmed, and when | records a hash so an edit is noticed | records the verifier and date | records name and date |

## What a pass means

- **Script pass:** every statement has a citation that resolves, and every quote is where it says it is. It does not mean the statements are true or supported. In CI, code citations were not opened.
- **Second-agent pass:** for this exact page text, a separate model found every statement stated by its cited text and every diagram element backed. The record carries a hash of the page, so any later edit turns the status line into "agent check out of date".
- **Human review:** a named person said they read it. The record also goes stale on edit.

## What still gets through, plainly

- **A paraphrase the second agent misjudges.** It is a language model. In a planted-error test of 28 items it caught every planted error and wrongly rejected two correct diagram items; the reverse mistake (accepting a subtle overreach) is the risk that matters, and the test is small. A pass is evidence, not proof.
- **A wrong source, faithfully quoted.** If the code is wrong, or the only document is wrong and nothing contradicts it, the page will be wrong with a perfect citation.
- **Speech-to-text errors** in transcripts (names, numbers, product terms). The skills and the linter push toward "what was said" phrasing and confirmation from another source; a mangled term the agent quotes verbatim is still a verbatim quote.
- **Absence claims** ("there is no scheduler"). They can only be cited to a listing or to the lines read; the claim is as strong as the search behind it, and the verifier can only judge what is shown to it.
- **Claims in places the linter does not treat as statements:** headings, the header row of a table, diagram edge labels and short link text. The script cannot tell a heading that names a topic from one that asserts something ("Retries three times"). Link text longer than ten words is treated as a statement and needs a citation; the rest is not checked, and the second agent is shown none of it unless the page also states it in a cited unit.
- **Omissions.** Nothing checks what a page leaves out, or that a page covers what a newcomer needs.
- **Code citations in CI.** Not opened there; unchecked until someone runs `lint-kb --require-checked` with the clones registered.
- **Someone editing a record by hand.** `verification` and `human_review` are hash-bound, so an edit to the page is noticed, but a record could be forged. Reviews are visible in the pull request diff; that is the control.
- **An agent that ignores the rules.** The skills and `AGENTS.md` are instructions; the script and the second agent are what hold when they are not followed.

## Where the pieces are

| Piece | File |
|---|---|
| The rules agents carry | `engine/AGENTS.md` |
| The linter | `engine/scripts/lint-kb.mjs`; [docs/lint-kb.md](lint-kb.md) |
| The second-agent skill and its brief | `engine/skills/aik-verify/` |
| Packet, stamp | `engine/scripts/verify-packet.mjs`, `verify-stamp.mjs` |
| Status line and index status | `engine/scripts/sync-status.mjs`, `build-index.mjs` |
| The writing standard and its lint rule | `global/standards/professional-work/playbooks/knowledge-work/playbook.md` section 12; `engine/scripts/lib/placeholder-content.mjs` |
| Human review | `engine/scripts/review.mjs` |
| Citation lookup for writers | `engine/scripts/cite.mjs` |
