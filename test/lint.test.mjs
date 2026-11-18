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
  return { ...r, codes: [...r.stdout.matchAll(/\[([a-z-]+)\]/g)].map((m) => m[1]) };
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
