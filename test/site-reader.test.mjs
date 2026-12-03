import test from 'node:test';
import assert from 'node:assert/strict';
import {
  splitLongDocs, expandSplitPages, addProcedureAids, findProcedures, parseGlossary, addGlossaryTips, summaryBoxLines, SPLIT_WORDS,
} from '../engine/scripts/lib/site-reader.mjs';
import { findBrokenInternalLinks } from '../engine/scripts/lib/site.mjs';

const longDoc = () => {
  const words = 'word '.repeat(Math.ceil(SPLIT_WORDS / 2));
  const body = ['# Guide', '', 'Intro.', '', '## Part A', '', words, '', '### Detail', '', 'See [^1].', '', '## Part B', '', words, '',
    '## Sources', '', '1. <a id="aik-src-1"></a>src', '', '---', '', '*Generated copy.*'].join('\n');
  return { path: 'ops/guide.md', text: `---\nid: "guide"\ntitle: "Ops guide"\n---\n${body}\n` };
};

test('a long page is split at its ## headings, keeps its address, and links into it follow the moved sections', () => {
  const other = { path: 'index.md', text: '---\nid: "index"\n---\n[a](ops/guide.md#detail) [b](ops/guide.md)\n' };
  const { docs, splits } = splitLongDocs([longDoc(), other]);
  assert.deepEqual(docs.map((d) => d.path), ['ops/guide.md', 'ops/guide/part-a.md', 'ops/guide/part-b.md', 'index.md']);
  const parent = docs[0].text;
  assert.match(parent, /## In this guide/);
  assert.match(parent, /\]\(guide\/part-a\.md\)/);
  assert.match(parent, /aik-src-1/, 'Sources stay on the overview');
  const partA = docs[1].text;
  assert.match(partA, /^# Part A$/m);
  assert.match(partA, /^## Detail$/m, 'sub-headings move up one level');
  assert.match(partA, /aik-src-1/, 'each part repeats Sources so its markers resolve');
  assert.match(docs[3].text, /\]\(ops\/guide\/part-a\.md#detail\)/);
  assert.match(docs[3].text, /\]\(ops\/guide\.md\)/);
  assert.equal(findBrokenInternalLinks(docs).length, 0);
  const sidebar = expandSplitPages(['index', { type: 'category', label: 'Ops', items: ['ops/guide'] }], splits);
  assert.deepEqual(sidebar[1].items[0], {
    type: 'category', label: 'Ops guide', collapsed: true, link: { type: 'doc', id: 'ops/guide' }, items: ['ops/guide/part-a', 'ops/guide/part-b'],
  });
});

test('short pages, pages with one section, and skipped pages stay whole', () => {
  const short = { path: 'a.md', text: '---\nid: "a"\n---\n# A\n\n## One\n\nx\n\n## Two\n\ny\n' };
  const one = longDoc(); one.text = one.text.replace('## Part B', 'Part B');
  const { docs, splits } = splitLongDocs([short, one, { ...longDoc(), path: 'index.md' }], { skip: new Set(['index.md']) });
  assert.equal(docs.length, 3);
  assert.equal(splits.size, 0);
});

test('a numbered procedure gets a flow diagram and a step-card marker; labels cannot break the diagram', () => {
  const lines = ['Intro', '', '1. Open the **form**', '2. Fill in [name](x.md) "quoted" ]]> <script>', '   more detail', '3. Submit', '', 'After'];
  const out = addProcedureAids(lines);
  const diagram = out.slice(out.indexOf('```mermaid'), out.indexOf('```', out.indexOf('```mermaid') + 1) + 1).join('\n');
  assert.match(diagram, /s1\["1\. Open the form"\]/);
  assert.doesNotMatch(diagram.replace(/\["[^"]*"\]/g, '').replace(/-->/g, ''), /["<>]/);
  assert.doesNotMatch(diagram, /<script|\]\]>/);
  assert.match(diagram, /s2 --> s3/);
  assert.ok(out.includes('<div class="aik-steps-marker"></div>'));
  assert.deepEqual(out.slice(-6), lines.slice(2), 'the list itself is unchanged');
});

test('procedures: two steps, more than twelve, and lists inside code are left alone', () => {
  assert.equal(findProcedures(['1. a', '2. b']).length, 0);
  assert.equal(findProcedures(Array.from({ length: 13 }, (_, i) => `${i + 1}. s`)).length, 0);
  assert.equal(findProcedures(['```', '1. a', '2. b', '3. c', '```']).length, 0);
});

test('glossary terms from a table or a list are explained on their first prose use only, as escaped text', () => {
  const terms = parseGlossary('| Term | Definition |\n|---|---|\n| KYC | Know "your" customer |\n- **SLA**: service level agreement\n');
  assert.deepEqual([...terms.keys()], ['KYC', 'SLA']);
  const out = addGlossaryTips(['# KYC', 'The KYC check, the `SLA` code and the SLA. KYC again.', '| KYC | x |'], terms);
  assert.equal(out[0], '# KYC');
  assert.match(out[1], /The <abbr class="aik-term" title="Know &#34;your&#34; customer">KYC<\/abbr> check/);
  assert.match(out[1], /`SLA` code and the <abbr[^>]*>SLA<\/abbr>\. KYC again\./);
  assert.equal(out[2], '| KYC | x |');
});

test('the summary box escapes page text and leaves out facts the page does not have', () => {
  const box = summaryBoxLines({ roles: ['new-hire <b>'], verified_at: { date: '2026-11-02' } }, 'w '.repeat(500)).join('\n');
  assert.match(box, /For<\/strong> new-hire &#60;b&#62;/);
  assert.match(box, /Reading time<\/strong> 2 min/);
  assert.match(box, /Last checked<\/strong> 2026-11-02/);
  const bare = summaryBoxLines({}, 'x').join('\n');
  assert.doesNotMatch(bare, /For<|Last checked/);
});

test('lists under Sources, and in a section that already has a diagram, get no flow diagram', () => {
  const steps = ['1. a', '2. b', '3. c'];
  assert.equal(findProcedures(['## Sources', '', ...steps]).length, 0);
  assert.equal(findProcedures(['## Flow', '', '```mermaid', 'flowchart LR', '```', '', ...steps]).length, 0);
  assert.equal(findProcedures(['## Flow', '', '```mermaid', '```', '## Next', '', ...steps]).length, 1);
});

test('review fixes: links in a part go one folder up, a plain --- is not a footer, all heading levels move up, terms never nest', () => {
  const words = 'word '.repeat(SPLIT_WORDS);
  const text = ['---', 'id: "g"', 'title: "G"', '---', '# G', '', '## One', '', words, '[other](other.md) ![img](pic.png) [web](https://x.y) [here](#two)', '',
    '#### Deep', '', '## Two', '', 'x', '', '---', '', 'after a rule'].join('\n');
  const { docs } = splitLongDocs([{ path: 'g.md', text: `${text}\n` }]);
  const one = docs.find((d) => d.path === 'g/one.md').text;
  assert.match(one, /\]\(\.\.\/other\.md\)/);
  assert.match(one, /\]\(\.\.\/pic\.png\)/);
  assert.match(one, /\]\(https:\/\/x\.y\)/);
  assert.match(one, /\]\(two\.md#two\)|\]\(#two\)/);
  assert.match(one, /^### Deep$/m);
  assert.match(docs.find((d) => d.path === 'g/two.md').text, /after a rule/, 'a plain rule stays in its section');
  assert.doesNotMatch(docs[0].text, /after a rule/);
  const terms = parseGlossary('- **customer**: a person\n- **know your customer**: checks on a customer\n');
  const out = addGlossaryTips(['We know your customer and every customer.'], terms)[0];
  assert.doesNotMatch(out, /title="[^"]*<abbr/);
  assert.equal((out.match(/<abbr/g) ?? []).length, 2);
});
