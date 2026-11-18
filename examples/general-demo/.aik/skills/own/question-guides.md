# Question guides for /aik-own

One short block per kind of target. Each question carries a `focus` (a short lowercase label such as `boundary`) that the note and the index group by. Ask the number of questions in `ownership.questions`, choosing the ones that fit the material best; if three plausible options cannot be found for a question, ask fewer questions rather than invent options.

**Distractor rule.** Every wrong option is a real statement taken from the parent, a sibling section, the left-out list, or the behaviour before the change. Never an invented joke, never a statement the material does not contain, and never an option that is obviously absurd.

**Own-words question, every kind** (focus `explain`, or a more specific label): "What would you check first if this turned out wrong after handover?" Record the answer as the person typed it; an empty answer is "not sure".

## Work artifacts

- `opportunity`: `problem` (who is affected, against another group named in the artifact); `evidence` (what the cited report shows, against what a different cited report shows).
- `epic`: `objective` (the objective against an objective of a sibling epic or of the parent); `boundary` (an out-of-scope item among in-scope items).
- `feature`, `story`: `boundary` (an out-of-scope item among in-scope items); `criterion edge` (what a numbered acceptance criterion requires in an edge case, for example a restart or a limit); `tier reason` (why the tier is what it is, against the high-tier triggers in the lifecycle).
- `design-note`: `decision` (the chosen option against a consequence it rules out); `failure` (what happens when the dependency the note cites fails).
- `brief`: `fact or proposal` (which statement is the agent's proposal, under "Proposed"); `scope paths` (which path the brief declares, against one it does not).
- `check`: `missing evidence` (which criterion has no evidence); `not run` (what was not run or observed).
- `release-note`: `not included` (what the release note says is not included).
- `outcome`: `source` (which ingested report supports the result).

## Documents of a team repo or ingested sources (a PRP, a design document)

`decision` (what was decided, against an alternative the document names); `boundary` (what is in or out of scope, against a neighbouring item); `risk` (a risk the document names, against a consequence it does not name for that risk).

## Code pull requests and branch changes

Quote lines of the changed files as they are at the head commit (set `path` on each item to the file). Draw the wrong options from the story, the brief and the behaviour before the change.

- `why the change` (the reason for the change, against the story it implements).
- `failure path` (what the changed code does on an error, a timeout or a restart).
- `proof` (which test shows a given acceptance criterion, against a test that shows another).
- `outside the brief` (which changed file is outside the brief's `paths`, against files inside them).

Run `node scripts/scope-check.mjs` first when the change touches files the brief does not list: its output is the quickest source of the `outside the brief` question.
