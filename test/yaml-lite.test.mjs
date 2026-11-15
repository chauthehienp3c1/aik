import test from 'node:test';
import assert from 'node:assert/strict';
import { parse, stringify, YamlError } from '../engine/scripts/lib/yaml-lite.mjs';
import { splitFrontmatter } from '../engine/scripts/lib/frontmatter.mjs';

test('parses the frontmatter shape from the design', () => {
  const v = parse(`title: Order checkout flow
summary: How an order goes from cart to paid, and where it can fail.
roles: [developer, ba-product, qa]
sources:
  - repo: shop-api
    paths: [src/checkout/, src/payments/]
  - confluence: "PAY/Checkout design"
verified_at: { date: 2026-11-15, commit: a1b2c3d }
evidence: verified        # comment
`, { numbers: false });
  assert.deepEqual(v, {
    title: 'Order checkout flow',
    summary: 'How an order goes from cart to paid, and where it can fail.',
    roles: ['developer', 'ba-product', 'qa'],
    sources: [{ repo: 'shop-api', paths: ['src/checkout/', 'src/payments/'] }, { confluence: 'PAY/Checkout design' }],
    verified_at: { date: '2026-11-15', commit: 'a1b2c3d' },
    evidence: 'verified',
  });
});

test('all-digit commit hashes stay strings when numbers are off, numbers otherwise', () => {
  assert.equal(parse('commit: 1234567', { numbers: false }).commit, '1234567');
  assert.equal(parse('n: 1234567').n, 1234567);
});

test('sequences at the same indent as their key, nested lists, empty values', () => {
  const v = parse('a:\n- 1\n- two\nb:\n  c:\n    - x: 1\n      y: [1,\n        2]\n  d:\ne: []\nf: {}\n');
  assert.deepEqual(v, { a: [1, 'two'], b: { c: [{ x: 1, y: [1, 2] }], d: null }, e: [], f: {} });
});

test('quotes, apostrophes and # inside values', () => {
  const v = parse(`a: "x: y # not a comment"\nb: 'it''s'\nc: Don't panic # real comment\nd: http://example.com/a#frag\n`);
  assert.deepEqual(v, { a: 'x: y # not a comment', b: "it's", c: "Don't panic", d: 'http://example.com/a#frag' });
});

test('rejects what it cannot read faithfully', () => {
  assert.throws(() => parse('a: |\n  text'), YamlError);
  assert.throws(() => parse('a: &x 1'), YamlError);
  assert.throws(() => parse('\ta: 1'), YamlError);
  assert.throws(() => parse('a: 1\na: 2'), /duplicate key/);
  assert.throws(() => parse('a: b: c'), /quote/);
  assert.throws(() => parse('a: [1, 2'), YamlError);
  assert.throws(() => parse('a: 1\n  b: 2'), YamlError);
  assert.throws(() => parse('__proto__: 1'), YamlError);
});

test('stringify round-trips what ingest writes', () => {
  const data = {
    schema_version: 1,
    sources: [
      { id: 'a-b', type: 'repo', location: 'https://x.example/a.git', commit: '1234567', note: 'has: colon # and hash', flag: true },
      { id: 'c', type: 'pdf', location: 'file name; rm -rf.pdf', empty: null },
    ],
    list: [],
    words: ['a', 'b'],
  };
  const back = parse(stringify(data));
  assert.equal(typeof back.sources[0].commit, 'string'); // quoted on write, so it is a string even with numbers on
  assert.equal(back.sources[0].note, 'has: colon # and hash');
  assert.equal(back.sources[0].flag, true);
  assert.equal(back.sources[1].empty, null);
  assert.equal(back.sources[1].location, 'file name; rm -rf.pdf');
  assert.deepEqual(back.words, ['a', 'b']);
  assert.deepEqual(back.list, []);
});

test('frontmatter split reports file-relative line numbers and unclosed blocks', () => {
  const r = splitFrontmatter('---\ntitle: T\nroles: [a]\n---\n# Body\n');
  assert.equal(r.data.title, 'T');
  assert.equal(r.body, '# Body\n');
  assert.equal(r.bodyStartLine, 5);
  assert.equal(splitFrontmatter('# no frontmatter').data, null);
  assert.throws(() => splitFrontmatter('---\ntitle: T\n'), /not closed/);
  assert.throws(() => splitFrontmatter('---\ntitle: a: b\n---\n'), (e) => e.line === 2);
});
