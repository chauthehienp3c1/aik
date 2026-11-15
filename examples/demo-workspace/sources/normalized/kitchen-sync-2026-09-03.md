---
source_id: kitchen-sync-2026-09-03
type: transcript
location: kitchen-sync.vtt
trust: transcript
fetched: 2026-11-15
meeting_date: 2026-09-03
content_hash: b547c902cbea337f4eeb1e51d4cc986300de18d32cb426048c3d523709c469df
adapter: transcript
---

> **Reading note:** this is a record of one discussion, not of what was built. Treat it as evidence for *why* something was decided and *who knows about it*; confirm outcomes against code, PRs or tickets before stating them as fact.

**Cleo Placeholder** [00:00:03]: Quick one on tickets: why did we put a queue between checkout and the kitchen display?

**Ada Example** [00:00:10]: Because the display app used to crash during the Friday rush and we lost tickets. With the queue they wait until the display reconnects. We looked at calling the display directly, but then checkout would block on it.

**Cleo Placeholder** [00:00:31]: Okay. And are we going to add a second kitchen location next quarter?

**Ben Sample** [00:00:41]: Probably, but nobody has decided how tickets get routed per location yet.
