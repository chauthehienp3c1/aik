# Adapter: transcript

**Status:** implemented. **How:** script, `scripts/adapters/transcript.mjs`. **Relies on:** nothing.

```bash
node scripts/ingest.mjs transcript sources/exports/kitchen-sync.vtt --id kitchen-sync-2026-09-03 --date 2026-09-03
```

- **`.vtt` (WebVTT)**: cue numbers, `NOTE` blocks and markup are dropped; `<v Name>` voice tags (or a leading `Name:`) give the speaker; consecutive cues by the same speaker are merged, keeping the start time: `**Name** [00:12:31]: text`.
- **`.txt`**: whitespace is tidied and the text is otherwise kept as-is. Plain-text exports differ too much between tools to parse reliably.

Every normalized transcript starts with a reading note, because of how this tier should be used: a transcript records a discussion at one point in time. It is good evidence for *why* something was decided and *who* knows about it. Confirm what was actually done against code, PRs or tickets before stating it as fact.

Trust tier `transcript`: fourth in the trust order in `AGENTS.md` (below code, history and tickets). Transcripts often contain personal and sensitive remarks: read the normalized file before committing it, and drop anything that should not live in git.
