import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseMarkdown, renderHtml, renderStorage, neutraliseMarkdown, isSafeHref } from '../engine/scripts/lib/render.mjs';

const html = (md, opts) => renderHtml(parseMarkdown(md), opts).html;

test('headings, paragraphs, emphasis, code spans and links', () => {
  const out = html('# Title\n\nSome **bold**, *italic* and `code <b>`.\nSecond line with a [link](https://example.com/a?b=1&c=2).\n');
  assert.match(out, /<h1 id="title">Title<\/h1>/);
  assert.match(out, /<strong>bold<\/strong>/);
  assert.match(out, /<em>italic<\/em>/);
  assert.match(out, /<code>code &lt;b&gt;<\/code>/);
  assert.match(out, /<a href="https:\/\/example.com\/a\?b=1&amp;c=2">link<\/a>/);
});

test('snake_case words are not turned into emphasis', () => {
  assert.match(html('use my_snake_case_name here'), /my_snake_case_name/);
  assert.doesNotMatch(html('use my_snake_case_name here'), /<em>/);
});

test('raw HTML in a page is shown as text, never passed through', () => {
  const out = html('Hello <script>alert(1)</script> and <img src=x onerror=alert(1)>\n\n<div onclick="x()">block</div>\n');
  assert.doesNotMatch(out, /<script/i);
  assert.doesNotMatch(out, /<img/i);
  assert.doesNotMatch(out, /<div/i);
  assert.match(out, /&lt;script&gt;alert\(1\)&lt;\/script&gt;/);
});

test('HTML comments are dropped, including multi-line ones, but not inside code fences', () => {
  const out = html('a <!-- hidden --> b\n\n<!--\nmulti\nline\n-->\n\n```\n<!-- kept in code -->\n```\n');
  assert.doesNotMatch(out, /hidden|multi/);
  assert.match(out, /&lt;!-- kept in code --&gt;/);
});

test('links: only http(s), mailto, anchors and relative paths survive', () => {
  for (const bad of ['javascript:alert(1)', 'JaVaScRiPt:alert(1)', 'data:text/html;base64,AAAA', 'vbscript:x', '//evil.example/x']) {
    assert.equal(isSafeHref(bad), false, bad);
    assert.doesNotMatch(html(`[x](${bad})`), /<a /);
  }
  for (const ok of ['https://a.example/b', 'mailto:a@b.example', '#top', '../x.md', 'x/y.md#z']) assert.equal(isSafeHref(ok), true, ok);
});

test('link attribute values are escaped (no attribute breakout)', () => {
  const out = html('[x](https://a.example/"onmouseover="alert(1))');
  assert.doesNotMatch(out, /onmouseover="alert/);
});

test('the caller decides where a link goes; null keeps the text only', () => {
  const link = (h) => (h === 'a.md' ? { href: 'a.html' } : null);
  const out = html('[A](a.md) and [B](b.md)', { link });
  assert.match(out, /<a href="a.html">A<\/a>/);
  assert.match(out, /and B/);
  assert.doesNotMatch(out, /b\.md/);
});

test('lists nest, numbered and bulleted', () => {
  const out = html('- one\n  - nested\n  - nested two\n- two\n\n1. first\n2. second\n');
  assert.match(out, /<ul>\n<li>one\n<ul>\n<li>nested<\/li>\n<li>nested two<\/li>\n<\/ul><\/li>\n<li>two<\/li>\n<\/ul>/);
  assert.match(out, /<ol>\n<li>first<\/li>\n<li>second<\/li>\n<\/ol>/);
});

test('tables with escaped pipes and inline markup', () => {
  const out = html('| A | B |\n|---|---|\n| `x` | a \\| b **c** |\n');
  assert.match(out, /<th>A<\/th><th>B<\/th>/);
  assert.match(out, /<td><code>x<\/code><\/td><td>a \| b <strong>c<\/strong><\/td>/);
});

test('footnotes: references link to a list at the end, repeated references get unique ids', () => {
  const out = html('First [^1] and again [^1], other [^2].\n\n## Evidence\n\n[^1]: [repo@abc1234] a.ts:1-2\n[^2]: second\n');
  assert.match(out, /<a href="#fn-1" id="fnref-1">1<\/a>/);
  assert.match(out, /<a href="#fn-1" id="fnref-1-2">1<\/a>/);
  assert.match(out, /<ol class="footnotes">/);
  assert.match(out, /<li id="fn-1" value="1">\[repo@abc1234\] a.ts:1-2 <a href="#fnref-1"/);
  const ids = [...out.matchAll(/ id="([^"]+)"/g)].map((m) => m[1]);
  assert.equal(new Set(ids).size, ids.length, 'ids are unique');
});

test('footnote labels that are not 1, 2, 3 keep their number in the list', () => {
  const { html } = renderHtml(parseMarkdown('A.[^3] B.[^14]\n\n[^3]: three\n[^14]: fourteen\n'), {});
  assert.match(html, /<li id="fn-3" value="3">/);
  assert.match(html, /<li id="fn-14" value="14">/);
});

test('a reference to an undefined footnote stays visible text', () => {
  assert.match(html('see [^9]'), /\[\^9\]/);
});

test('code fences: language class is sanitised, content escaped', () => {
  const out = html('```js" onload="x\n<b>&</b>\n```\n');
  assert.match(out, /<pre><code class="language-js">&lt;b&gt;&amp;&lt;\/b&gt;<\/code><\/pre>/);
  assert.doesNotMatch(out, /onload/);
});

test('mermaid blocks are kept, as their source text in a pre.mermaid', () => {
  const out = html('```mermaid\nsequenceDiagram\n  A->>B: hi\n```\n');
  assert.match(out, /<pre class="mermaid">sequenceDiagram\n  A-&gt;&gt;B: hi<\/pre>/);
});

test('block quotes keep their content (the review banner is one)', () => {
  const out = html('> **Review status.** Not reviewed by a human.\n');
  assert.match(out, /<blockquote>\n<p><strong>Review status.<\/strong> Not reviewed by a human.<\/p>\n<\/blockquote>/);
});

test('heading ids are unique', () => {
  const { headings } = renderHtml(parseMarkdown('## A\n\n## A\n\n## A\n'));
  assert.deepEqual(headings.map((h) => h.id), ['a', 'a-2', 'a-3']);
});

test('Confluence storage: macros for code, page links, CDATA safe, mermaid falls back to code', () => {
  const link = (h) => (h === 'x.md' ? { page: 'Page X' } : null);
  const out = renderStorage(parseMarkdown('# T\n\n[go](x.md) [^1]\n\n```mermaid\nA-->B\n```\n\n```js\nlet s = "]]>";\n```\n\n[^1]: note\n'), { link });
  assert.match(out, /<h2>T<\/h2>/);
  assert.match(out, /<ac:link><ri:page ri:content-title="Page X" \/><ac:plain-text-link-body><!\[CDATA\[go\]\]><\/ac:plain-text-link-body><\/ac:link>/);
  assert.match(out, /Diagram \(Mermaid source/);
  assert.match(out, /<ac:structured-macro ac:name="code"><ac:plain-text-body><!\[CDATA\[A-->B\]\]>/);
  assert.match(out, /<ac:parameter ac:name="language">js<\/ac:parameter>/);
  assert.ok(!out.includes('"]]>";'), 'a closing CDATA marker in the code is split, not passed through');
  assert.match(out, /<p><sup>\[1\]<\/sup> note<\/p>/);
});

test('Confluence storage never contains raw HTML from the page', () => {
  const out = renderStorage(parseMarkdown('<script>x</script> <ac:structured-macro ac:name="x">'));
  assert.doesNotMatch(out, /<script/);
  assert.doesNotMatch(out, /<ac:structured-macro ac:name="x">/);
});

test('the Markdown bundle neutralises raw HTML outside code but leaves code and autolinks alone', () => {
  const out = neutraliseMarkdown('Text <script>x</script> and `<b>code</b>` <https://ok.example/a> <!-- gone -->\n\n```\n<div>kept</div>\n```\n');
  assert.doesNotMatch(out, /<script/);
  assert.match(out, /&lt;script>x&lt;\/script>/);
  assert.match(out, /`<b>code<\/b>`/);
  assert.match(out, /<https:\/\/ok.example\/a>/);
  assert.doesNotMatch(out, /gone/);
  assert.match(out, /<div>kept<\/div>/);
});
