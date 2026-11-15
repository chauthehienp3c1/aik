# Work

One folder per work item: `work/<ID>/` (for example `work/PEB-42/`). What goes in it, and how much, is set out in
[`WORKING-AGREEMENT.md`](../WORKING-AGREEMENT.md); the kinds and their sections are in the `lifecycle` block of
`atlas.config.yaml` (the engine's defaults apply until you change it).

Create an artifact with `node scripts/work.mjs new <kind> <ID> --owner "Name"`; check with `node scripts/lint-work.mjs`
(`lint-kb` runs it too). Keep each one to a screen. The person who owns an artifact approves it with
`node scripts/work.mjs approve` at a terminal; until then it is a proposal. Mismatches go in [`findings/`](../findings/).
