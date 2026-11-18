// Work artifacts, findings and their scripts: the demo's work item must lint clean, and every rule is shown to
// catch a planted fault (so a rule that stopped working would fail here, not pass vacuously).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { copyDemoWithClone, copyDemo, script, aik, codesOf, edit, readFile, write, tmp, ROOT, node } from './helpers.mjs';
import { recordApproval } from '../engine/scripts/work.mjs';
import { recordDecision } from '../engine/scripts/lib/findings.mjs';

const lintWork = (ws, extra = []) => script(ws, 'lint-work.mjs', extra);
const W = (ws, ...args) => script(ws, 'work.mjs', args);
const FINDINGS = (ws, ...args) => script(ws, 'findings.mjs', args);
const sync = (ws) => script(ws, 'sync-status.mjs');
const only = (r, code) => codesOf(r).filter((c) => c === code).length;

test('the demo work item lints clean: no errors, and one warning that is the point of its check', () => {
  const ws = copyDemoWithClone();
  const r = lintWork(ws, ['--require-checked']);
  assert.equal(r.status, 0, r.stdout);
  assert.deepEqual([...new Set(codesOf(r))], ['criterion-no-evidence']);
  assert.match(r.stdout, /9 artifact\(s\), 0 error\(s\), 1 warning\(s\)\. 0 approved by their owner\. 7 open finding\(s\), 0 decided/);
});

test('the lifecycle defaults work with no lifecycle block at all', () => {
  const ws = copyDemoWithClone();
  assert.doesNotMatch(readFile(path.join(ws, 'aik.config.yaml')), /^lifecycle:/m); // the block ships commented out
  assert.equal(lintWork(ws).status, 0);
  // and a freshly initialised workspace has none of this to complain about
  const dir = path.join(tmp(), 'fresh');
  assert.equal(aik(['init', 'fresh', dir]).status, 0);
  const r = node([path.join(dir, 'scripts', 'lint-work.mjs'), '--workspace', dir]);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /0 artifact\(s\)/);
});

// --- planted faults in a slim artifact ------------------------------------------------------------------

test('planted fault: a requirement added to a slim artifact with no quote -> claim-uncited', () => {
  const ws = copyDemoWithClone();
  edit(ws, 'work/PEB-42/story.md', '- The rule applies to the text for an order that is ready. [^3]', '- The rule applies to the text for an order that is ready. [^3]\n- The text must also be encrypted at rest.');
  const r = lintWork(ws);
  assert.equal(r.status, 1);
  assert.ok(codesOf(r).includes('claim-uncited'));
  assert.match(r.stdout, /slim artifact/);
});

test('planted fault: a quote that is not in the original -> citation-quote-missing', () => {
  const ws = copyDemoWithClone();
  edit(ws, 'work/PEB-42/feature.md', '"exactly once, even if the sending job restarts"', '"exactly once, even when the queue is down"');
  const r = lintWork(ws);
  assert.equal(r.status, 1);
  assert.ok(codesOf(r).includes('citation-quote-missing'));
});

test('planted fault: a slim artifact that cites something other than its original -> derived-uncited', () => {
  const ws = copyDemoWithClone();
  let t = readFile(path.join(ws, 'work/PEB-42/opportunity.md'));
  t = t.replace(/\[support-sync-2026-11-10\]/g, '[notify-prd-original]').replace(/@00:\d\d:\d\d /g, 'L17-17 ');
  fs.writeFileSync(path.join(ws, 'work/PEB-42/opportunity.md'), t);
  const r = lintWork(ws);
  assert.ok(codesOf(r).includes('derived-uncited'), r.stdout);
});

test('planted fault: an over-budget artifact warns, and a stated reason silences it', () => {
  const ws = copyDemoWithClone();
  const filler = Array.from({ length: 700 }, (_, i) => `word${i}`).join(' ');
  edit(ws, 'work/PEB-42/design-note.md', '- The send time is worked out once, when the text is first due.', `- The send time is worked out once, when the text is first due.\n- ${filler}`);
  let r = lintWork(ws);
  assert.ok(codesOf(r).includes('over-budget'), r.stdout);
  assert.equal(r.status, 0); // a warning: budgets guide, they do not block
  edit(ws, 'work/PEB-42/design-note.md', 'kind: design-note\n', 'kind: design-note\nbudget_reason: "a long migration plan that the team agreed must be in one place"\n');
  r = lintWork(ws);
  assert.ok(!codesOf(r).includes('over-budget'), r.stdout);
});

test('planted fault: a paragraph repeated from the parent -> repeats-parent', () => {
  const ws = copyDemoWithClone();
  edit(ws, 'work/PEB-42/design-note.md', 'A restart finds the existing entry and does not create a second one.', 'A restart finds the existing entry and does not create a second one. A held text is sent exactly once, even if the sending job restarts.');
  const r = lintWork(ws);
  assert.ok(codesOf(r).includes('repeats-parent'), r.stdout);
});

test('planted fault: a sentence copied from a knowledge-base page the artifact links to -> repeats-kb', () => {
  const ws = copyDemoWithClone();
  const sentence = 'The allowed moves are defined in one table, `transitions`, in the code; `delivered` and `cancelled` have no moves out of them.';
  assert.ok(readFile(path.join(ws, 'kb/domain/order-lifecycle.md')).includes(sentence), 'the demo page has the sentence this test copies');
  edit(ws, 'work/PEB-42/design-note.md', '## Consequences\n', `## Consequences\n\nSee [the lifecycle](../../kb/domain/order-lifecycle.md). ${sentence}\n`);
  const r = lintWork(ws);
  assert.ok(codesOf(r).includes('repeats-kb'), r.stdout);
  // the same sentence without the link is not flagged: only pages the artifact links to are compared
  const ws2 = copyDemoWithClone();
  edit(ws2, 'work/PEB-42/design-note.md', '## Consequences\n', `## Consequences\n\n${sentence}\n`);
  assert.ok(!codesOf(lintWork(ws2)).includes('repeats-kb'));
});

test('planted fault: a criterion marked met with nothing cited -> criterion-unevidenced; a criterion dropped -> criteria-count', () => {
  const ws = copyDemoWithClone();
  edit(ws, 'work/PEB-42/check.md', '3. **no evidence** - the text is scheduled, but no cited line or test shows what happens when the sending job restarts.', '3. **met** - the text is scheduled and survives a restart.');
  let r = lintWork(ws);
  assert.equal(r.status, 1);
  assert.ok(codesOf(r).includes('criterion-unevidenced'), r.stdout);
  // restore, then drop criterion 4
  const ws2 = copyDemoWithClone();
  edit(ws2, 'work/PEB-42/check.md', /4\. \*\*met\*\*[^\n]*\n/.exec(readFile(path.join(ws2, 'work/PEB-42/check.md')))[0], '');
  r = lintWork(ws2);
  assert.ok(codesOf(r).includes('criteria-count'), r.stdout);
});

test('a "no evidence" verdict needs no citation, and a "met" verdict that cites only nothing does', () => {
  const ws = copyDemoWithClone();
  const r = lintWork(ws);
  assert.ok(!codesOf(r).includes('claim-uncited')); // criterion 3 of the demo check is "no evidence" with nothing to cite
});

test('planted fault: a brief whose proposals are not labelled -> proposal-unlabelled', () => {
  const ws = copyDemoWithClone();
  edit(ws, 'work/PEB-42/brief-developer.md', '*Agent proposal. Not fact, not approved by anyone, and never copied into kb/.*\n', '');
  const r = lintWork(ws);
  assert.ok(codesOf(r).includes('proposal-unlabelled'), r.stdout);
});

test('planted fault: a kb page linking to a brief -> kb-from-brief (proposals never flow into kb/)', () => {
  const ws = copyDemoWithClone();
  edit(ws, 'kb/open-questions.md', '## Evidence', 'See the [developer brief](../work/PEB-42/brief-developer.md).\n\n## Evidence');
  const r = script(ws, 'lint-kb.mjs');
  assert.equal(r.status, 1);
  assert.ok(codesOf(r).includes('kb-from-brief'), r.stdout);
});

test('planted fault: a high-tier feature with no design note -> tier-needs-design-note (a warning)', () => {
  const ws = copyDemoWithClone();
  fs.rmSync(path.join(ws, 'work/PEB-42/design-note.md'));
  const r = lintWork(ws);
  assert.ok(codesOf(r).includes('tier-needs-design-note'), r.stdout);
});

test('planted fault: a secret-shaped string in an artifact -> secret', () => {
  const ws = copyDemoWithClone();
  edit(ws, 'work/PEB-42/design-note.md', '## Open questions\n', `## Open questions\n\n- Is ghp_${'a1B2c3D4e5'.repeat(4)} still valid?\n`);
  assert.ok(codesOf(lintWork(ws)).includes('secret'));
});

test('planted fault: a missing section, an unknown kind and a stray file are all named', () => {
  const ws = copyDemoWithClone();
  edit(ws, 'work/PEB-42/story.md', '## Out of scope\n\nNot stated in the original.\n\n', '');
  write(path.join(ws, 'work/PEB-42/notes.md'), '---\ntitle: x\nkind: story\nowner: a\norigin: b\n---\n\n# x\n');
  write(path.join(ws, 'work/stray.md'), '# stray\n');
  const r = lintWork(ws);
  assert.ok(codesOf(r).includes('section-missing'), r.stdout);
  assert.ok(codesOf(r).includes('work-kind-unknown'), r.stdout);
  assert.ok(codesOf(r).includes('work-file-stray'), r.stdout);
});

test('citations into work/ and kb/ resolve, and a path that tries to leave the workspace is rejected', () => {
  const ws = copyDemoWithClone();
  edit(ws, 'work/PEB-42/release-note.md', '[work/PEB-42/story.md] L33-33', '[work/../../etc/passwd] L1-1');
  const r = lintWork(ws);
  assert.equal(r.status, 1);
  assert.ok(codesOf(r).some((c) => c.startsWith('citation-')), r.stdout);
  // pointing at the wrong line of a real file is caught too
  const ws2 = copyDemoWithClone();
  edit(ws2, 'work/PEB-42/release-note.md', '[work/PEB-42/story.md] L33-33', '[work/PEB-42/story.md] L3-3');
  assert.ok(codesOf(lintWork(ws2)).includes('citation-quote-missing'));
});

// --- left-out -------------------------------------------------------------------------------------------

test('left-out: a rule the artifact does not cite is listed in the first pile; freshness is checked', () => {
  const ws = copyDemoWithClone();
  assert.equal(script(ws, 'left-out.mjs', ['work/PEB-42/feature.md', '--check']).status, 0);
  const text = readFile(path.join(ws, 'work/PEB-42/left-out-feature.md'));
  const cues = text.split('## Not cited, and repeats')[0];
  assert.match(cues, /shall send an SMS to the customer when the order is ready/); // an obligation the feature does not carry is shown, not hidden
  assert.match(cues, /99\.9% uptime/);
  assert.doesNotMatch(text, /Messages must not be sent to a customer between 22:00/); // the rule the feature cites is not "left out"

  // a throwaway slim artifact that cites only the executive summary leaves the buried rule in the first pile
  const r = W(ws, 'new', 'story', 'X-1', '--owner', 'a', '--origin', 'notify-prd-original', '--derived-from', 'notify-prd-original');
  assert.equal(r.status, 0, r.stderr);
  edit(ws, 'work/X-1/story.md', '## Objective\n', '## Objective\n\nThe document describes an initiative. [^1]\n');
  fs.appendFileSync(path.join(ws, 'work/X-1/story.md'), '\n[^1]: [notify-prd-original] L17-17 "This document describes a comprehensive initiative"\n');
  assert.equal(script(ws, 'left-out.mjs', ['work/X-1/story.md']).status, 0);
  const lo = readFile(path.join(ws, 'work/X-1/left-out-story.md'));
  assert.match(lo.split('## Not cited, and repeats')[0], /between 22:00 and 07:00 in the customer's local time/);

  // editing the artifact makes the list stale
  edit(ws, 'work/PEB-42/feature.md', 'No text is sent to a customer between 22:00 and 07:00 in the customer\'s local time. [^1]\n\n## In scope', 'No text is sent to a customer between 22:00 and 07:00 in the customer\'s local time. [^1] Also quiet.\n\n## In scope');
  assert.equal(script(ws, 'left-out.mjs', ['work/PEB-42/feature.md', '--check']).status, 1);
  assert.ok(codesOf(lintWork(ws)).includes('left-out-stale'));
});

test('left-out: one list per slim artifact, so a work item with several does not overwrite them', () => {
  const ws = copyDemoWithClone();
  const files = fs.readdirSync(path.join(ws, 'work/PEB-42')).filter((f) => f.startsWith('left-out-')).sort();
  assert.deepEqual(files, ['left-out-feature.md', 'left-out-opportunity.md', 'left-out-story.md']);
});

// --- completeness check ---------------------------------------------------------------------------------

function completenessReport(ws, rel, verdictFor) {
  const p = script(ws, 'verify-packet.mjs', [rel, '--completeness']);
  assert.equal(p.status, 0, p.stdout + p.stderr);
  const file = path.join(ws, '.aik/verify', `${rel.replace(/[^A-Za-z0-9]+/g, '-').replace(/-md$/, '')}.completeness.packet.md`);
  const packet = readFile(file);
  const sha = /packet_sha256: ([0-9a-f]{64})/.exec(packet)[1];
  const ids = [...packet.matchAll(/^## (B\d+) /gm)].map((m) => m[1]);
  const report = path.join(ws, '.aik/verify/report.json');
  fs.writeFileSync(report, JSON.stringify({ page: rel, packet_sha256: sha, verifier: 'test', results: ids.map((id) => ({ id, verdict: verdictFor(id), note: 'because' })) }));
  return { report, ids };
}

test('completeness check: the packet lists every uncited block, a "missing" verdict blocks the stamp, and an all-clear report records it', () => {
  const ws = copyDemoWithClone();
  const rel = 'work/PEB-42/story.md';
  const packetResult = completenessReport(ws, rel, () => 'not relevant');
  assert.equal(packetResult.ids.length, 9); // the story cites 6 of 15 blocks of its original
  // one block judged missing: nothing is stamped
  const bad = completenessReport(ws, rel, (id) => (id === 'B15' ? 'missing' : 'not relevant'));
  let r = script(ws, 'verify-stamp.mjs', [rel, '--completeness', '--report', bad.report]);
  assert.notEqual(r.status, 0);
  assert.doesNotMatch(readFile(path.join(ws, rel)), /completeness_check/);
  // a report that skips a block is refused too
  const skip = completenessReport(ws, rel, () => 'covered');
  const j = JSON.parse(readFile(skip.report));
  j.results.pop();
  fs.writeFileSync(skip.report, JSON.stringify(j));
  assert.notEqual(script(ws, 'verify-stamp.mjs', [rel, '--completeness', '--report', skip.report]).status, 0);
  // a clean report records the check, and the banner says so
  const good = completenessReport(ws, rel, () => 'not relevant');
  r = script(ws, 'verify-stamp.mjs', [rel, '--completeness', '--report', good.report]);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(readFile(path.join(ws, rel)), /completeness_check:/);
  assert.match(readFile(path.join(ws, rel)), /Completeness check: \*\*passed/);
  // editing the artifact afterwards shows the record as out of date
  edit(ws, rel, 'A text due at 12:00 local time is sent immediately.', 'A text due at 12:00 local time is sent at once.');
  const l = lintWork(ws);
  assert.ok(codesOf(l).includes('completeness-outdated') || codesOf(l).includes('status-banner-stale'), l.stdout);
});

// --- approvals and decisions are for people ------------------------------------------------------------

test('an agent cannot approve an artifact or decide a finding: both refuse without a terminal and write nothing', () => {
  const ws = copyDemoWithClone();
  const before = readFile(path.join(ws, 'work/PEB-42/story.md'));
  const r = W(ws, 'approve', 'work/PEB-42/story.md');
  assert.notEqual(r.status, 0);
  assert.match(r.stderr, /interactive terminal/);
  assert.equal(readFile(path.join(ws, 'work/PEB-42/story.md')), before);
  const f = readFile(path.join(ws, 'findings/F-0001.md'));
  const d = FINDINGS(ws, 'decide', 'F-0001', '--resolution', 'intentional');
  assert.notEqual(d.status, 0);
  assert.match(d.stderr, /interactive terminal/);
  assert.equal(readFile(path.join(ws, 'findings/F-0001.md')), f);
  assert.doesNotMatch(readFile(path.join(ws, 'findings/F-0001.md')), /decision:/);
});

test('hand-written approval and decision records are caught: wrong hash, and edits after the fact', () => {
  const ws = copyDemoWithClone();
  // a forged approval (hash that is not of this text) is reported as out of date, never as approved
  edit(ws, 'work/PEB-42/design-note.md', 'kind: design-note\n', `kind: design-note\napproval:\n  approved_by: nobody\n  date: 2026-11-15\n  content_hash: ${'0'.repeat(64)}\n`);
  let r = lintWork(ws);
  assert.ok(codesOf(r).includes('approval-outdated') || codesOf(r).includes('status-banner-stale'), r.stdout);
  assert.match(r.stdout, /0 approved by their owner/);
  // a real approval (written by the script's recording function), then an edit
  const ws2 = copyDemoWithClone();
  recordApproval(ws2, 'work/PEB-42/design-note.md', 'Ben Sample');
  r = lintWork(ws2);
  assert.match(r.stdout, /1 approved by their owner/);
  assert.match(readFile(path.join(ws2, 'work/PEB-42/design-note.md')), /Approved by Ben Sample/);
  edit(ws2, 'work/PEB-42/design-note.md', 'does not create a second one.', 'does not create a second one at all.');
  r = lintWork(ws2);
  assert.ok(codesOf(r).includes('approval-outdated') || codesOf(r).includes('status-banner-stale'), r.stdout);
  assert.match(r.stdout, /0 approved by their owner/);
  // a decision, then an edit to the finding: the decision is out of date
  const ws3 = copyDemoWithClone();
  recordDecision(ws3, 'F-0003', { by: 'Priya Demo', resolution: 'document-is-wrong', note: 'the draft is stale' });
  FINDINGS(ws3, 'index');
  assert.equal(lintWork(ws3).status, 0);
  edit(ws3, 'findings/F-0003.md', 'The draft says the ordering service retries a failed charge up to three times', 'The draft says the ordering service retries a failed charge up to five times');
  r = lintWork(ws3);
  assert.ok(codesOf(r).includes('decision-outdated'), r.stdout);
  // a decision with a forged hash is an error
  const ws4 = copyDemoWithClone();
  recordDecision(ws4, 'F-0002', { by: 'Priya Demo', resolution: 'intentional' });
  edit(ws4, 'findings/F-0002.md', /content_hash: [0-9a-f]{64}/.exec(readFile(path.join(ws4, 'findings/F-0002.md')))[0], `content_hash: ${'f'.repeat(64)}`);
  assert.ok(codesOf(lintWork(ws4)).some((c) => c === 'decision-hash' || c === 'decision-outdated'));
});

// --- findings -------------------------------------------------------------------------------------------

test('findings: both sides must be cited; a one-sided finding is refused, and a hand-written one is caught', () => {
  const ws = copyDemoWithClone();
  const oneSided = FINDINGS(ws, 'new', '--title', 'Only one side', '--expected', 'The draft says X.', '--expected-cite', '[ordering-design] L19-19 "not paid within 15 minutes"', '--observed', 'The code does Y.');
  assert.notEqual(oneSided.status, 0);
  assert.equal(fs.readdirSync(path.join(ws, 'findings')).filter((f) => /^F-\d+\.md$/.test(f)).length, 7); // nothing was written
  const badCite = FINDINGS(ws, 'new', '--title', 'Bad quote', '--expected', 'The draft says X.', '--expected-cite', '[ordering-design] L19-19 "this is not in the document at all"', '--observed', 'The code does Y.', '--observed-cite', '[pebble-api@2d462c2] src/orders/lifecycle.ts:1-1');
  assert.notEqual(badCite.status, 0);
  // a hand-written finding with an unevidenced side
  write(path.join(ws, 'findings/F-0008.md'), '---\nid: F-0008\ntitle: Hand written\ndate: 2026-11-15\nraised_by: someone\nstatus: open\n---\n\n# F-0008: Hand written\n\n## Expected\n\nThe draft says something.\n\n## Observed\n\nThe code says something else.\n\n## Evidence\n\n');
  const r = lintWork(ws);
  assert.ok(codesOf(r).includes('finding-one-sided') || codesOf(r).includes('claim-uncited'), r.stdout);
  // ids are sequential and the file name must match the id
  write(path.join(ws, 'findings/F-0009.md'), readFile(path.join(ws, 'findings/F-0001.md')));
  assert.ok(codesOf(lintWork(ws)).includes('finding-id'));
});

test('findings: a second new finding gets the next id and the generated views are regenerated, never edited by hand', () => {
  const ws = copyDemoWithClone();
  const r = FINDINGS(ws, 'new', '--title', 'Extra', '--expected', 'The draft says the status is named confirmed.', '--expected-cite', '[ordering-design] L19-19 "placed, paid, **confirmed**, preparing"', '--observed', 'The status type has accepted.', '--observed-cite', '[pebble-api@2d462c2] src/orders/lifecycle.ts:1-1');
  assert.equal(r.status, 0, r.stderr + r.stdout);
  assert.ok(fs.existsSync(path.join(ws, 'findings/F-0008.md')));
  assert.match(readFile(path.join(ws, 'findings/index.md')), /F-0008/);
  assert.match(readFile(path.join(ws, 'kb/doc-vs-code.md')), /F-0008/);
  assert.equal(lintWork(ws).status, 0);
  // hand-editing a generated view is caught
  edit(ws, 'kb/doc-vs-code.md', '## Open (8)', '## Open (8) - edited by hand');
  const l = lintWork(ws);
  assert.equal(l.status, 1);
  assert.ok(codesOf(l).includes('generated-stale'));
  assert.equal(FINDINGS(ws, 'index').status, 0);
  assert.equal(lintWork(ws).status, 0);
});

// --- scope-check ----------------------------------------------------------------------------------------

test('scope-check: a file outside the brief is reported (exit 2), and a change inside it is clean (exit 0)', () => {
  const ws = copyDemoWithClone();
  const brief = 'work/PEB-42/brief-developer.md';
  let r = script(ws, 'scope-check.mjs', [brief, '--files', 'src/notifications/sms.ts,tests/quiet-hours.test.ts,src/payments/charge.ts']);
  assert.equal(r.status, 2, r.stdout + r.stderr);
  assert.match(r.stdout, /Outside the declared scope:\s+src\/payments\/charge\.ts/);
  assert.match(r.stdout, /kb\/domain\/order-lifecycle\.md/); // a page resting on a touched file is named, to be refreshed after merge
  r = script(ws, 'scope-check.mjs', [brief, '--range', 'main..feature/quiet-hours', '--source', 'pebble-api']);
  assert.equal(r.status, 2, r.stdout + r.stderr);
  assert.match(r.stdout, /4 file\(s\) changed; 3 inside the declared paths, 1 outside/);
  // inside the declared paths, and touching no page's sources: nothing to report
  r = script(ws, 'scope-check.mjs', [brief, '--files', 'tests/quiet-hours.test.ts']);
  assert.equal(r.status, 0, r.stdout);
});

test('scope-check: arguments are validated, never passed to a shell', () => {
  const ws = copyDemoWithClone();
  const brief = 'work/PEB-42/brief-developer.md';
  const marker = path.join(tmp(), 'pwned');
  for (const range of [`main;touch ${marker}..HEAD`, '$(touch x)..HEAD', '--output=x..HEAD', 'main..feature/quiet-hours --stat', '../..']) {
    const r = script(ws, 'scope-check.mjs', [brief, `--range=${range}`, '--source', 'pebble-api']);
    assert.equal(r.status, 1, `${range}: ${r.stdout}${r.stderr}`);
  }
  assert.ok(!fs.existsSync(marker));
  for (const repo of ['a/b;rm -rf x', '../etc', 'owner/name extra', '-bad/name']) {
    const r = script(ws, 'scope-check.mjs', [brief, '--pr', '1', '--repo', repo]);
    assert.equal(r.status, 1, `${repo}: ${r.stdout}${r.stderr}`);
  }
  for (const pr of ['1;ls', '-1', 'abc', '99999999999']) {
    const r = script(ws, 'scope-check.mjs', [brief, `--pr=${pr}`, '--repo', 'owner/name']);
    assert.equal(r.status, 1, `${pr}: ${r.stdout}${r.stderr}`);
  }
  // an artifact path that is not a brief inside work/ is refused
  assert.equal(script(ws, 'scope-check.mjs', ['../../etc/passwd', '--files', 'a']).status, 1);
});

// --- ids and kinds cannot escape ------------------------------------------------------------------------

test('work item ids and kinds are validated: nothing can be created outside work/<ID>/', () => {
  const ws = copyDemoWithClone();
  const outside = path.dirname(ws);
  const before = fs.readdirSync(outside).length;
  for (const id of ['../evil', '..', 'a/b', '.hidden', 'a b', 'x'.repeat(65), '/abs', 'a\\b', '']) {
    const r = W(ws, 'new', 'story', id, '--owner', 'a');
    assert.notEqual(r.status, 0, `id "${id}" was accepted`);
  }
  for (const kind of ['../story', 'story/../../x', 'Story', '', 'nope']) {
    const r = W(ws, 'new', kind, 'OK-1', '--owner', 'a');
    assert.notEqual(r.status, 0, `kind "${kind}" was accepted`);
  }
  for (const role of ['../qa', 'qa/x']) {
    const r = W(ws, 'new', 'brief', 'OK-1', '--role', role, '--owner', 'a', '--parent', 'work/PEB-42/story.md');
    assert.notEqual(r.status, 0, `role "${role}" was accepted`);
  }
  for (const parent of ['../../kb/index.md', 'work/PEB-42/../../kb/index.md', 'work/PEB-42/nope.md']) {
    const r = W(ws, 'new', 'story', 'OK-1', '--owner', 'a', '--parent', parent);
    assert.notEqual(r.status, 0, `parent "${parent}" was accepted`);
  }
  assert.ok(!fs.existsSync(path.join(ws, 'work/OK-1')));
  assert.equal(fs.readdirSync(outside).length, before);
  // and a valid one works, and refuses to overwrite
  assert.equal(W(ws, 'new', 'story', 'OK-1', '--owner', 'a').status, 0);
  assert.notEqual(W(ws, 'new', 'story', 'OK-1', '--owner', 'a').status, 0);
  // a `derived_from` that names a path rather than a source id is refused by the linter
  edit(ws, 'work/OK-1/story.md', 'owner: a\n', 'owner: a\nderived_from: ../../etc/passwd\n');
  assert.ok(codesOf(lintWork(ws)).some((c) => c === 'frontmatter-schema' || c === 'derived-source-unknown'));
});

// --- the lifecycle is configuration ---------------------------------------------------------------------

const CONFIG_BLOCK = `
lifecycle:
  kinds:
    experiment:
      stage: discover
      owner_role: ba-product
      parents: [opportunity]
      sections: [Hypothesis, Measure, Open questions]
    epic:
      enabled: false
`;

test('a custom artifact kind added purely through config and a template needs no code change', () => {
  const ws = copyDemoWithClone();
  fs.appendFileSync(path.join(ws, 'aik.config.yaml'), CONFIG_BLOCK);
  // without a template the scaffold says exactly what is missing
  let r = W(ws, 'new', 'experiment', 'PEB-42', '--owner', 'priya', '--parent', 'work/PEB-42/opportunity.md');
  assert.notEqual(r.status, 0);
  assert.match(r.stderr, /templates\/work\/experiment\.md/);
  write(path.join(ws, 'templates/work/experiment.md'), '# {{title}}\n\n## Hypothesis\n<!-- what we think will happen -->\n\n## Measure\n<!-- how we will know -->\n\n## Open questions\n<!-- unanswered -->\n');
  r = W(ws, 'new', 'experiment', 'PEB-42', '--owner', 'priya', '--parent', 'work/PEB-42/opportunity.md', '--title', 'Try a quiet period for one week');
  assert.equal(r.status, 0, r.stderr);
  assert.ok(fs.existsSync(path.join(ws, 'work/PEB-42/experiment.md')));
  edit(ws, 'work/PEB-42/experiment.md', '## Hypothesis\n<!-- what we think will happen -->', '## Hypothesis\n\nFewer late-night tickets.');
  r = lintWork(ws);
  assert.equal(r.status, 0, r.stdout);
  // its required sections are enforced like any other kind's
  edit(ws, 'work/PEB-42/experiment.md', '## Measure\n<!-- how we will know -->\n\n', '');
  assert.ok(codesOf(lintWork(ws)).includes('section-missing'));
  // a kind that may only hang under certain parents is enforced
  assert.notEqual(W(ws, 'new', 'experiment', 'PEB-43', '--owner', 'p', '--parent', 'work/PEB-42/story.md').status, 0);
  // and the team's engine upgrade never removes the team's template (it is not in the lock)
  const lock = JSON.parse(readFile(path.join(ws, '.aik/engine.lock.json')));
  assert.ok(!Object.keys(lock.files).includes('templates/work/experiment.md'));
});

test('a kind switched off in config is reported when a file of that kind exists; a mistake in the block is named', () => {
  const ws = copyDemoWithClone();
  fs.appendFileSync(path.join(ws, 'aik.config.yaml'), CONFIG_BLOCK);
  write(path.join(ws, 'work/PEB-42/epic.md'), '---\ntitle: An epic\nkind: epic\nowner: a\norigin: b\n---\n\n# An epic\n\n## Objective\n\nx\n\n## In scope\n\nx\n\n## Out of scope\n\nx\n\n## Open questions\n\n- x?\n');
  let r = lintWork(ws);
  assert.ok(codesOf(r).includes('kind-disabled'), r.stdout);
  // a setting the engine does not know is refused when the config is read, naming the setting
  const ws2 = copyDemoWithClone();
  fs.appendFileSync(path.join(ws2, 'aik.config.yaml'), '\nlifecycle:\n  kinds:\n    story:\n      sectionz: [A]\n');
  r = lintWork(ws2);
  assert.equal(r.status, 1);
  assert.match(r.stderr + r.stdout, /sectionz/);
  // a new kind with no stage or sections is a lifecycle-config error from the linter
  const ws3 = copyDemoWithClone();
  fs.appendFileSync(path.join(ws3, 'aik.config.yaml'), '\nlifecycle:\n  kinds:\n    brand-new:\n      owner_role: qa\n');
  r = lintWork(ws3);
  assert.ok(codesOf(r).includes('lifecycle-config'), r.stdout);
  assert.match(r.stdout, /needs a stage/);
});

test('team overrides to budgets and sections apply per kind and leave the other kinds alone', () => {
  const ws = copyDemoWithClone();
  fs.appendFileSync(path.join(ws, 'aik.config.yaml'), '\nlifecycle:\n  budgets:\n    human_words: 60\n');
  const r = lintWork(ws);
  const over = r.stdout.split('\n').filter((l) => l.includes('[over-budget]'));
  assert.ok(over.length >= 1, r.stdout);
  assert.ok(over.every((l) => /opportunity|feature|story|outcome|release-note/.test(l)), over.join('\n'));
  assert.ok(over.every((l) => !/design-note|brief-|check\.md/.test(l)), 'brief-budget kinds keep their own budget'); // 600-word kinds are not affected
});

// --- the sync status banner -----------------------------------------------------------------------------

test('the status banner on an artifact is generated, and a hand-edited one is caught', () => {
  const ws = copyDemoWithClone();
  assert.match(readFile(path.join(ws, 'work/PEB-42/feature.md')), /Not approved by its owner \(priya\)/);
  edit(ws, 'work/PEB-42/feature.md', 'Not approved by its owner (priya).', 'Approved by the whole team.');
  const r = lintWork(ws);
  assert.ok(codesOf(r).includes('status-banner-stale'), r.stdout);
  assert.equal(sync(ws).status, 0);
  assert.equal(lintWork(ws).status, 0);
});

test('the engine ships the working agreement, templates and schemas a workspace needs', () => {
  for (const f of ['engine/WORKING-AGREEMENT.md', 'engine/schema/work.schema.json', 'engine/schema/finding.schema.json', 'engine/schema/migrations/0002-from-2-to-3.mjs']) assert.ok(fs.existsSync(path.join(ROOT, f)), f);
  for (const k of ['opportunity', 'epic', 'feature', 'story', 'design-note', 'brief', 'check', 'release-note', 'outcome']) assert.ok(fs.existsSync(path.join(ROOT, 'engine/templates/work', `${k}.md`)), k);
  const agreement = readFile(path.join(ROOT, 'engine/WORKING-AGREEMENT.md'));
  assert.ok(agreement.split(/\s+/).length < 700, 'the working agreement is one page');
  void copyDemo;
});

// --- roles are free text: nothing is checked against aik.config.yaml -------------------------------------

const withoutRoles = (ws) => {
  const f = path.join(ws, 'aik.config.yaml');
  fs.writeFileSync(f, readFile(f).replace(/^roles: .*\n/m, ''));
  assert.doesNotMatch(readFile(f), /^roles:/m);
};

test('a workspace with no roles list lints and builds work artifacts as before', () => {
  const ws = copyDemoWithClone();
  withoutRoles(ws);
  const r = lintWork(ws, ['--require-checked']);
  assert.equal(r.status, 0, r.stdout);
  assert.deepEqual([...new Set(codesOf(r))], ['criterion-no-evidence']);
  assert.equal(W(ws, 'new', 'brief', 'OK-1', '--role', 'auditor', '--owner', 'a', '--parent', 'work/PEB-42/story.md').status, 0);
});

test('a brief for any role slug and an owner_role of any slug are accepted, with or without roles in config', () => {
  for (const strip of [false, true]) {
    const ws = copyDemoWithClone();
    if (strip) withoutRoles(ws);
    write(path.join(ws, 'work/PEB-42/brief-auditor.md'), readFile(path.join(ws, 'work/PEB-42/brief-qa.md')).replace('role: qa', 'role: auditor'));
    fs.appendFileSync(path.join(ws, 'aik.config.yaml'), '\nlifecycle:\n  kinds:\n    brief:\n      owner_role: compliance-lead\n');
    const r = lintWork(ws);
    assert.ok(!codesOf(r).includes('role-unknown'), r.stdout);
    assert.ok(!codesOf(r).includes('lifecycle-config'), r.stdout);
    assert.equal(r.status, 0, r.stdout);
  }
});
