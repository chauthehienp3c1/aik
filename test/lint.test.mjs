import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { copyDemo, script, write, page, DEMO, node } from './helpers.mjs';

const CITED = '\n# T\n\n> One line.\n\nCheckout rejects an empty cart and charges the order. [^1]\n\n## Evidence\n\n[^1]: [pebble-api@2d462c2] src/orders/checkout.ts:3-6\n';

const GOOD_FM = `title: T
summary: One line.
roles: [developer]
sources:
  - repo: pebble-api
    paths: [src/orders/]
verified_at: { date: 2026-11-15, commit: 2d462c2 }
evidence: verified`;

function lintWith(files, { sync = false } = {}) {
  const ws = copyDemo();
  for (const [rel, text] of Object.entries(files)) write(path.join(ws, rel), text);
  if (sync) script(ws, 'sync-status.mjs');
  const r = script(ws, 'lint-kb.mjs');
  return { ...r, ws, codes: [...r.stdout.matchAll(/\[([a-z-]+)\]/g)].map((m) => m[1]) };
}

// the demo's work item deliberately has one warning: a criterion with no evidence (that is what its check shows)
const DEMO_NOISE = ['index-stale', 'criterion-no-evidence'];

test('the demo workspace passes lint, doctor and the index check', () => {
  assert.equal(node([path.join(DEMO, 'scripts', 'lint-kb.mjs'), '--workspace', DEMO]).status, 0);
  assert.equal(node([path.join(DEMO, 'scripts', 'build-index.mjs'), '--workspace', DEMO, '--check']).status, 0);
  assert.equal(node([path.join(DEMO, 'scripts', 'doctor.mjs'), '--workspace', DEMO]).status, 0);
});

test('a well-formed new page passes', () => {
  const r = lintWith({ 'kb/flows/ok.md': page(GOOD_FM.replace('roles: [developer]', 'roles: [developer]\nkind: flow'), CITED) }, { sync: true });
  assert.match(r.stdout, /index-stale/); // new page not yet in the generated index: proves the index is checked
  assert.deepEqual(r.codes.filter((c) => !DEMO_NOISE.includes(c)), []);
});

test('bad frontmatter is rejected', () => {
  const r = lintWith({ 'kb/x.md': page('title: T\nroles: developer\nevidence: certain') });
  assert.equal(r.status, 1);
  assert.ok(r.codes.includes('frontmatter-schema'));
  assert.match(r.stdout, /roles: expected array/);
  assert.match(r.stdout, /evidence: must be one of/);
});

test('unreadable and missing frontmatter are rejected', () => {
  assert.ok(lintWith({ 'kb/a.md': '---\ntitle: a: b\n---\n# x' }).codes.includes('frontmatter-parse'));
  assert.ok(lintWith({ 'kb/b.md': '# no frontmatter' }).codes.includes('frontmatter-missing'));
});

test('dead internal links are rejected, live ones and URLs are not', () => {
  const r = lintWith({ 'kb/x.md': page(GOOD_FM, '\n# T\n\n[dead](nowhere.md) [live](glossary.md) [web](https://example.com/x)\n\n## Evidence\n') });
  assert.equal(r.codes.filter((c) => c === 'link-broken').length, 1);
  assert.match(r.stdout, /nowhere\.md/);
});

test('oversized and wrongly typed diagrams are rejected', () => {
  const big = Array.from({ length: 20 }, (_, i) => `N${i}`).join(' --> ');
  const r = lintWith({
    'kb/flows/big.md': page(`${GOOD_FM}\nkind: flow`, `\n# T\n\n\`\`\`mermaid\nflowchart LR\n  ${big}\n\`\`\`\n\n## Evidence\n`),
  });
  assert.ok(r.codes.includes('mermaid-size'), r.stdout);
  assert.ok(r.codes.includes('mermaid-type'), r.stdout); // a flowchart on a flow page must be a sequenceDiagram
  const ok = lintWith({
    'kb/flows/seq.md': page(`${GOOD_FM}\nkind: flow`, '\n# T\n\n```mermaid\nsequenceDiagram\n  A->>B: x\n```\n\n## Evidence\n'),
  });
  assert.ok(!ok.codes.includes('mermaid-type'));
});

test('evidence rules: verified needs a repo; a repo source needs a commit; unknown sources; an unlisted audience tag is not an error', () => {
  const r = lintWith({
    'kb/a.md': page('title: A\nsummary: s\nroles: [developer]\nsources:\n  - markdown: ordering-design\nverified_at: { date: 2026-11-15 }\nevidence: verified'),
    'kb/b.md': page('title: B\nsummary: s\nroles: [wizard]\nsources:\n  - repo: pebble-api\n    paths: [src/]\nverified_at: { date: 2026-11-15 }\nevidence: inferred'),
    'kb/c.md': page('title: C\nsummary: s\nroles: [all]\nsources:\n  - repo: nope\nverified_at: { date: 2026-11-15, commit: abc1234 }\nevidence: inferred'),
  });
  for (const code of ['evidence-verified', 'commit-missing', 'source-unknown']) assert.ok(r.codes.includes(code), `${code} missing in:\n${r.stdout}`);
  assert.ok(!r.codes.includes('role-unknown'), 'roles are free audience hints, never checked against a list');
});

test('secrets are rejected', () => {
  const r = lintWith({ 'kb/x.md': page(GOOD_FM, '\n# T\n\nkey ghp_abcdefghijklmnopqrstuvwxyz0123456789ABCD\n\n## Evidence\n') });
  assert.ok(r.codes.includes('secret'));
});

test('placeholders only need title, summary and status (roles are optional)', () => {
  const r = lintWith({ 'kb/x.md': page('title: P\nsummary: Not filled in yet.\nroles: [all]\nstatus: placeholder', '\n# P\n') });
  assert.deepEqual(r.codes.filter((c) => !DEMO_NOISE.includes(c)), []);
});

test('a page with no roles key and a page with arbitrary audience tags both pass the frontmatter schema', () => {
  const r = lintWith({
    'kb/x.md': page('title: P\nsummary: Not filled in yet.\nstatus: placeholder', '\n# P\n'),
    'kb/y.md': page('title: Q\nsummary: Not filled in yet.\nroles: [auditor, new-hire, Compliance Lead]\nstatus: placeholder', '\n# Q\n'),
  });
  assert.ok(!r.codes.includes('frontmatter-schema'), r.stdout);
  assert.ok(!r.codes.includes('role-unknown'), r.stdout);
});

test('--strict turns warnings into failure', () => {
  const ws = copyDemo();
  write(path.join(ws, 'kb/x.md'), page(GOOD_FM, CITED.replace(/\n## Evidence[\s\S]*$/, '\n[^1]: [pebble-api@2d462c2] src/orders/checkout.ts:3-6\n')));
  script(ws, 'sync-status.mjs');
  node([path.join(ws, 'scripts', 'build-index.mjs'), '--workspace', ws]);
  assert.equal(script(ws, 'lint-kb.mjs').status, 0, script(ws, 'lint-kb.mjs').stdout);
  assert.equal(script(ws, 'lint-kb.mjs', ['--strict']).status, 1);
});

test('--mermaid-cli fails clearly when mmdc is missing, instead of pretending', () => {
  const ws = copyDemo();
  const r = node([path.join(ws, 'scripts', 'lint-kb.mjs'), '--workspace', ws, '--mermaid-cli'], { env: { ...process.env, PATH: path.dirname(process.execPath) } });
  assert.equal(r.status, 1);
  assert.match(r.stderr, /mmdc/);
});

// ---- writing: placeholder content ------------------------------------------------------------------------------------------------------

const FILLER_BODY = [
  '', '# T', '', '> One line.', '',
  '## Endpoints', '',
  '| Method | Validation | Note |',
  '|---|---|---|',
  '| POST | not found [^1] | \u2014 |',
  '| GET | `@PreAuthorize` [^1] | Charges the order. [^1] |', '',
  '- Unknown',
  '- N/A.',
  '- tbd [^1]',
  '- Checkout charges the order. [^1]', '',
  '## Nothing here', '',
  '## Parent', '',
  '### Child', '',
  'Checkout rejects an empty cart. [^1]', '',
  '```',
  '| literal | none |',
  '```', '',
  '## Evidence', '',
  '[^1]: [pebble-api@2d462c2] src/orders/checkout.ts:3-6', '',
].join('\n');

test('placeholder-content: filler cells and items and headings with nothing under them are errors; real content, fences and parent headings are not', () => {
  const r = lintWith({ 'kb/flows/filler.md': page(GOOD_FM.replace('roles: [developer]', 'roles: [developer]\nkind: flow'), FILLER_BODY) }, { sync: true });
  const hits = [...r.stdout.matchAll(/kb\/flows\/filler\.md:(\d+) error \[placeholder-content\] (.+)/g)];
  assert.equal(r.status, 1);
  assert.deepEqual(hits.map((m) => m[2].replace(/ is filler.*| has nothing under it.*/, '')), [
    'table cell "not found [^1]"', 'table cell "\u2014"', 'list item "Unknown"', 'list item "N/A."', 'list item "tbd [^1]"', 'heading "Nothing here"',
  ]);
  const lineOf = (needle) => FILLER_BODY.split('\n').findIndex((l) => l.includes(needle)) + 1;
  const offset = bodyOffset() + 4; // sync-status put the three banner lines and a blank line under the title
  assert.equal(Number(hits[0][1]), lineOf('not found') + offset);
  assert.equal(Number(hits[5][1]), lineOf('## Nothing here') + offset);
  assert.match(hits[5][2], /write what the sources show, or remove the heading/);
});

function bodyOffset() {
  // page() writes "---\n<frontmatter>\n---\n" and then the body, so body line k is file line k + frontmatter lines + 2
  return GOOD_FM.replace('roles: [developer]', 'roles: [developer]\nkind: flow').split('\n').length + 2;
}

test('placeholderFindings: the whole text decides (case-insensitive, markup and footnote markers ignored); sentences that merely contain the words are fine; comments do not count as content', async () => {
  const { placeholderFindings, isFiller } = await import('../engine/scripts/lib/placeholder-content.mjs');
  for (const f of ['not found', 'Not Found.', 'UNKNOWN', '(none shown)', 'none shown', 'None shown [^3]', 'none found', 'n/a', 'N/A', 'n/a.', '**N/A**', 'TBD', 'not found in the sources', 'not found in repo', 'Not found in the repository.', 'no data', 'No data', '\u2014', '-', '\u2013', '--', 'to be confirmed']) assert.ok(isFiller(f), f);
  for (const f of ['None of the callers retry [^1]', 'Unknown-host handler', 'The order is not found when the id is wrong. [^1]', 'N/A rate applies to refunds', '']) assert.ok(!isFiller(f), f);
  // a value written as code, or a lone "None", is not an absence statement
  for (const f of ['`None`', '`unknown`', '`n/a`', '`not found`', 'None', 'none', '*None*', '(none)', 'The `None` default applies', 'No data loss on retry']) assert.ok(!isFiller(f), f);
  assert.deepEqual(placeholderFindings('# T\n\nA claim. [^1]\n', 1), []);
  assert.deepEqual(placeholderFindings('# T\n\n## Open questions\n\n<!-- delete when empty -->\n', 1).map((f) => f.line), [3], 'a heading holding only a template comment is empty');
  assert.deepEqual(placeholderFindings('# T\n\n## Evidence\n\n[^1]: [a@b] c:1-1\n', 5), [], 'footnote definitions are content');
  assert.deepEqual(placeholderFindings('a | b\n---|---\nx | none shown\n', 1).map((f) => f.line), [3], 'a table without outer pipes');
  assert.deepEqual(placeholderFindings('| Mode | Default |\n|---|---|\n| retry | `None` |\n| cache | None |\n', 1), [], 'a code value and a lone None are values');
  assert.deepEqual(placeholderFindings('| a | b |\n|---|---|\n| x | \u2014 |\n| y | no data |\n', 1).map((f) => f.line), [3, 4]);
});

const TREE = ['```text', 'src/              # application code', '  orders/         # checkout and order state', '    checkout.ts   # charges the order', '```'].join('\n');

test('an annotated source tree is a code block: a citation just before or just after it satisfies lint and learn check; without one it is uncited', () => {
  const fm = GOOD_FM.replace('roles: [developer]', 'roles: [developer]\nkind: flow');
  const after = `\n# T\n\n> One line.\n\n## Layout\n\n${TREE}\n\n[^1]\n\n## Evidence\n\n[^1]: [pebble-api@2d462c2] src/orders/checkout.ts:3-6\n`;
  const before = `\n# T\n\n> One line.\n\n## Layout\n\nThe checkout code is under src/orders. [^1]\n\n${TREE}\n\n## Evidence\n\n[^1]: [pebble-api@2d462c2] src/orders/checkout.ts:3-6\n`;
  const none = `\n# T\n\n> One line.\n\n## Layout\n\n${TREE}\n\n## Other\n\nCheckout charges the order. [^1]\n\n## Evidence\n\n[^1]: [pebble-api@2d462c2] src/orders/checkout.ts:3-6\n`;
  for (const [name, body] of [['after', after], ['before', before]]) {
    const r = lintWith({ [`kb/flows/tree-${name}.md`]: page(fm, body) }, { sync: true });
    assert.ok(!r.codes.includes('claim-uncited'), `${name}: ${r.stdout}`);
    assert.ok(!r.codes.includes('placeholder-content'), name);
    const learnCheck = script(r.ws, 'learn.mjs', ['check', `kb/flows/tree-${name}.md`]);
    assert.doesNotMatch(learnCheck.stdout + learnCheck.stderr, /code block|sample/i, name);
  }
  const r = lintWith({ 'kb/flows/tree-none.md': page(fm, none) }, { sync: true });
  assert.ok(r.codes.includes('claim-uncited'), 'a tree with no adjacent citation is flagged');
});

test('placeholder-content is not checked on open-questions.md or on pages that declare kind: reference (they record what is unknown)', () => {
  const body = '\n# T\n\n> One line.\n\n| Item | Owner |\n|---|---|\n| Retry budget | unknown [^1] |\n| Cache TTL | \u2014 [^1] |\n\n## Evidence\n\n[^1]: [pebble-api@2d462c2] src/orders/checkout.ts:3-6\n';
  const ref = lintWith({ 'kb/reference/inv.md': page(GOOD_FM.replace('roles: [developer]', 'roles: [developer]\nkind: reference'), body.replace('> One line.\n', '> One line.\n\nAs listed. [^1]\n')) }, { sync: true });
  assert.ok(!ref.codes.includes('placeholder-content'), ref.stdout);
  const flow = lintWith({ 'kb/flows/inv2.md': page(GOOD_FM.replace('roles: [developer]', 'roles: [developer]\nkind: flow'), body.replace('> One line.\n', '> One line.\n\nAs listed. [^1]\n')) }, { sync: true });
  assert.ok(flow.codes.includes('placeholder-content'), 'the same table on a flow page is flagged');
});

test('a page with real content in every table, list and section is not flagged, and the demo workspace has no placeholder-content', () => {
  const r = lintWith({ 'kb/flows/ok2.md': page(GOOD_FM.replace('roles: [developer]', 'roles: [developer]\nkind: flow'), CITED) }, { sync: true });
  assert.ok(!r.codes.includes('placeholder-content'));
  const demo = node([path.join(DEMO, 'scripts', 'lint-kb.mjs'), '--workspace', DEMO]);
  assert.doesNotMatch(demo.stdout, /placeholder-content/);
});
