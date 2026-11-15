# Adapter: transcript

**Status:** implemented. **How:** script, `scripts/adapters/transcript.mjs`. **Relies on:** nothing.

```bash
node scripts/ingest.mjs transcript sources/exports/kitchen-sync.vtt --id kitchen-sync-2026-09-03 --date 2026-09-03
```

- **`.vtt` (WebVTT)**: cue numbers, `NOTE` blocks and markup are dropped; `<v Name>` voice tags (or a leading `Name:`) give the speaker; consecutive cues by the same speaker are merged, keeping the start time: `**Name** [00:12:31]: text`.
- **`.txt`**: whitespace is tidied and the text is otherwise kept as-is. Plain-text exports differ too much between tools to parse reliably.

Every normalized transcript starts with a reading note, because of how this tier should be used: a transcript records a discussion at one point in time. It is good evidence for *why* something was decided and *who* knows about it. Confirm what was actually done against code, PRs or tickets before stating it as fact.

**Speech-to-text mangles names, numbers and product terms** ("Kafka" becomes "Cuffka", "15" becomes "50", a service name becomes a similar common word). The normalized file keeps what the export says. A page cites a turn by timestamp with a verbatim quote (`[source-id] @00:12:31 "..."`), should present it as what the speaker said, and should not state a name or number found only in a transcript as fact until another source confirms it. `lint-kb` warns on statements that rest only on a transcript and are not phrased as what someone said. Keep timestamps (prefer `.vtt` over `.txt`): a citation without one is rejected for transcripts that have them.

Trust tier `transcript`: fourth in the trust order in `AGENTS.md` (below code, history and tickets). Transcripts often contain personal and sensitive remarks: read the normalized file before committing it, and drop anything that should not live in git.

## Optional: your own provider

Atlas ships no live Zoom or Teams connector. The default is a downloaded `.vtt`, as above. A team that wants one writes its own skill in `adapters/<name>/` whose `SKILL.md` says `provides: transcripts.get` and which returns the speakers, timestamped text, meeting date and source URL, then runs `atlas adapters set transcript.zoom skill:<name>` (or `transcript.teams`) and opens a pull request. See [Connecting sources automatically](README.md#connecting-sources-automatically-optional).
