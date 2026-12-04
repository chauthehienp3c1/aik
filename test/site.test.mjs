// `aik publish site`: the knowledge base as a Docusaurus site, built locally, deployed to gh-pages only after a typed confirmation.
// Nothing here needs the network or a real npm: `npm` is a stand-in script on PATH that records what it was asked and writes a build/,
// and GitHub is a local bare repository reached through git's own `url.<base>.insteadOf`. (The real build, with real npm, is run by
// hand: see docs/status.md.) Throwaway HOME and aik home.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { ROOT, tmp, write, readFile, copyDemo, node, aik, edit } from './helpers.mjs';
import {
  docPathOf, convertPage, convertPages, sourcesSection, siteHeaderLines, buildSidebar, siteSettings, parseChoice, recordTemplate, templateProblems, assertTemplate,
  findBrokenInternalLinks, assertConvertedDocLinks,
  materialiseTemplate, siteDir, assembleSite, buildSite, buildWarnings, defaultRun, analyseTemplate, isBenignNpmOutputLine,
} from '../engine/scripts/lib/site.mjs';
import { detectDocsPath, sanitizeDocusaurusConfig } from '../engine/scripts/lib/site-template-adapt.mjs';
import { DEPLOY_BRANCH, DEPLOY_MARKER } from '../engine/scripts/lib/site-deploy.mjs';
import { runPublish } from '../engine/scripts/publish.mjs';
import { loadConfig } from '../engine/scripts/lib/workspace.mjs';
import { bannerText, reviewState } from '../engine/scripts/lib/status.mjs';

const BUNDLED = path.join(ROOT, 'engine', 'publishers', 'docusaurus', 'default');
const publish = (ws, args, opts = {}) => node([path.join(ws, 'scripts', 'publish.mjs'), '--workspace', ws, ...args], opts);
const g = (cwd, ...args) => { const r = spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.invalid', '-c', 'init.defaultBranch=main', ...args], { cwd, encoding: 'utf8' }); assert.equal(r.status, 0, `git ${args.join(' ')}: ${r.stderr}`); return r.stdout.trim(); };

/** `npm` as a script on PATH: records "<cwd> <args>", and builds a build/ that copies what the template was given. */
function npmStub() {
  const bin = tmp('npm-bin-');
  const log = path.join(bin, 'npm.log');
  write(path.join(bin, 'npm'), `#!/bin/sh
printf '%s %s\\n' "$(pwd)" "$*" >> "${log}"
case "$1" in
  install) mkdir -p node_modules ;;
  run) case "$2" in
    build) mkdir -p build && echo '<html>built</html>' > build/index.html && cp aik-site.json build/aik-site.json && cp -R docs build/docs && cp sidebars.generated.json build/ ;;
    serve) echo serving ;;
  esac ;;
esac
`);
  fs.chmodSync(path.join(bin, 'npm'), 0o755);
  return { env: { PATH: `${bin}${path.delimiter}${process.env.PATH}` }, calls: () => (fs.existsSync(log) ? readFile(log).trim().split('\n') : []) };
}

/** A stand-in for the real runner: the same, plus npm answered in-process and GitHub redirected to a local bare repository. */
function fakeRun({ bare, buildFiles = { 'index.html': '<html>built</html>' } } = {}) {
  const calls = [];
  const run = (cmd, args, opts = {}) => {
    calls.push([cmd, ...args].join(' '));
    if (cmd === 'npm') {
      const cwd = opts.cwd;
      if (args[0] === 'install') fs.mkdirSync(path.join(cwd, 'node_modules'), { recursive: true });
      else if (args[1] === 'build') {
        fs.mkdirSync(path.join(cwd, 'build'), { recursive: true });
        for (const [f, t] of Object.entries(buildFiles)) write(path.join(cwd, 'build', f), t);
        fs.copyFileSync(path.join(cwd, 'aik-site.json'), path.join(cwd, 'build', 'aik-site.json'));
      }
      return { status: 0, stdout: '', stderr: '' };
    }
    const env = bare ? { GIT_CONFIG_COUNT: '1', GIT_CONFIG_KEY_0: `url.file://${bare}.insteadOf`, GIT_CONFIG_VALUE_0: 'https://github.com/o/r.git', ...opts.env } : opts.env;
    return defaultRun(cmd, args, { ...opts, env });
  };
  return { run, calls };
}

// ---- the pages ---------------------------------------------------------------------------------------------------------------------

const page = (rel, body, data = null, title) => ({ rel, text: '', data, body, title: title ?? /^#\s+(.+)$/m.exec(body)?.[1] ?? rel });

test('a page becomes plain Markdown for Docusaurus: braces, angle brackets and comments are inert, footnotes become a Sources section, diagrams kept, a short header with the review details collapsed, a generated note at the end', () => {
  const body = [
    '# Placing an order', '',
    '> **Review status.** Not reviewed by a human. An agent drafted this page.', '',
    'A statement with a footnote.[^1] Braces {like this} and a < b and List<String> and <thing> and <script>alert(1)</script> stay text.',
    '<!-- a comment that must not reach the site -->', '',
    '```mermaid', 'flowchart LR', '  A --> B', '```', '',
    '```ts', 'const x = {a: 1}; // <div> in code', '```', '',
    'Inline `code <b>` is untouched, and so is `[x](y.md)` in code.', '',
    '[^1]: [pebble-api@2d462c2] src/a.ts:1-2 "quote {x} <y>"',
  ].join('\n');
  const data = { evidence: 'verified', verified_at: { date: '2026-10-20', commit: '75319f4' }, summary: 'How an order is placed.' };
  const p = page('kb/flows/place-order.md', body, data);
  const out = convertPage(p, { byRel: new Map([[p.rel, p]]), unresolved: [], workspace: 'pebble-aik', commit: 'abc1234', date: '2026-11-16' });
  assert.equal(out.path, 'flows/place-order.md');
  const t = out.text;
  assert.match(t, /^---\nid: "place-order"\ntitle: "Placing an order"\ndescription: "How an order is placed\."\n---\n# Placing an order\n\n> Draft · not agent-checked · source 75319f4\n\n<details class="aik-review-details"><summary>Review details<\/summary>\n\n- Human review: \*\*Not reviewed by a human\.\*\*/);
  assert.match(t, /- Evidence: \*\*Verified\*\*\n- Checked against the sources on 20 Oct 2026, at commit 75319f4\n\n<\/details>\n/);
  assert.doesNotMatch(t, /\*\*Verified\*\* · checked 2026-10-20/, 'the long evidence line is gone');
  assert.match(t, /footnote\.\[\\\[1\\\]\]\(#aik-src-1\) Braces \{like this\} and a < b|footnote\.\[\\\[1\\\]\]\(#aik-src-1\) Braces \{like this\} and a &lt; b/);
  assert.match(t, /List&lt;String> and &lt;thing> and &lt;script>alert\(1\)<\/script>|List&lt;String> and &lt;thing> and &lt;script>alert\(1\)&lt;\/script>/);
  assert.doesNotMatch(t, /<script>|<thing>|a comment that must not reach/);
  assert.match(t, /```mermaid\nflowchart LR\n {2}A --> B\n```/);
  assert.match(t, /const x = \{a: 1\}; \/\/ <div> in code/, 'a code block is left exactly as it is');
  assert.match(t, /`code <b>`.*`\[x\]\(y\.md\)`/);
  assert.doesNotMatch(t, /\[\^1\]/, 'no footnote syntax is left: the definition became a row');
  assert.match(t, /\n## Sources\n\n1\. <a id="aik-src-1"><\/a><strong>pebble-api<\/strong> · src\/a\.ts:1-2 · <details class="aik-source-quote"><summary>Quoted text<\/summary><code>quote &#123;x&#125; &#60;y&#62;<\/code><\/details>\n/);
  assert.match(t, /\n---\n\n\*Generated from `kb\/flows\/place-order\.md` in the pebble-aik workspace at commit abc1234 on 2026-11-16\. This is a copy: do not edit it; edit the workspace and publish again\.\*\n$/);
});

const MANIFEST = { sources: [
  { id: 'pebble-api', type: 'repo', location: 'git@github.com:acme/api.git' },
  { id: 'ordering-design', type: 'document', location: 'https://example.com/design' },
  { id: 'local-api', type: 'repo', location: '/not/a/remote' },
] };
const convertWith = (body, data, opts = {}) => {
  const p = page('kb/x.md', body, data);
  return convertPage(p, { byRel: new Map([[p.rel, p]]), unresolved: [], workspace: 'w', commit: 'abc1234', date: '2026-11-16', ...opts }).text;
};

test('footnotes become a Sources section: rows numbered by first marker, path:lines linked when the remote is known, the quote collapsed, the Evidence heading replaced', () => {
  const body = [
    '# Order', '',
    'Second claim.[^b] First claim.[^a] A design claim.[^d] A local one.[^c] A table: | x [^a] |', '',
    '```', 'literal [^a] in a fence', '```', '',
    '## Evidence', '',
    '[^a]: [pebble-api@2d462c2] src/orders/checkout.ts:3-6 "charge(order)"',
    '[^b]: [pebble-api@2d462c2] src/app/(routes)/page.tsx:1-1',
    '[^c]: [local-api@fff0000] x.ts:1-1 "no remote"',
    '[^d]: [ordering-design] L4-6 "An order is paid within 15 minutes"',
    '[^z]: [pebble-api@2d462c2] src/unused.ts:9-9',
  ].join('\n');
  const t = convertWith(body, { evidence: 'verified', verified_at: { date: '2026-10-20', commit: '2d462c2aa' } }, { manifest: MANIFEST });
  assert.match(t, /Second claim\.\[\\\[1\\\]\]\(#aik-src-1\) First claim\.\[\\\[2\\\]\]\(#aik-src-2\) A design claim\.\[\\\[3\\\]\]\(#aik-src-3\) A local one\.\[\\\[4\\\]\]\(#aik-src-4\)/, 'numbered in the order the markers appear');
  assert.match(t, /literal \[\^a\] in a fence/, 'a fence is left alone');
  assert.doesNotMatch(t, /^## Evidence/m, 'the Evidence heading that held only definitions is gone');
  const rows = t.slice(t.indexOf('## Sources')).split('\n').filter((l) => /^\d+\. /.test(l));
  assert.equal(rows.length, 4, 'a definition no marker refers to is not shown');
  assert.equal(rows[0], '1. <a id="aik-src-1"></a><strong>pebble-api</strong> · <a href="https://github.com/acme/api/blob/2d462c2/src/app/%28routes%29/page.tsx#L1">src/app/(routes)/page.tsx:1</a>');
  assert.match(rows[1], /^2\. <a id="aik-src-2"><\/a><strong>pebble-api<\/strong> · <a href="https:\/\/github\.com\/acme\/api\/blob\/2d462c2\/src\/orders\/checkout\.ts#L3-L6">src\/orders\/checkout\.ts:3-6<\/a> · <details class="aik-source-quote"><summary>Quoted text<\/summary><code>charge\(order\)<\/code><\/details>$/);
  assert.match(rows[2], /^3\. .*<strong>ordering-design<\/strong> · <a href="https:\/\/example\.com\/design">L4-6<\/a> · <details/);
  assert.match(rows[3], /^4\. .*<strong>local-api<\/strong> · x\.ts:1 · <details/, 'no remote known: the locator is plain text');
  assert.doesNotMatch(t, /unused\.ts/);
  const off = convertWith(body, { evidence: 'verified', verified_at: { date: '2026-10-20', commit: '2d462c2aa' } }, { manifest: MANIFEST, clickableCitations: false });
  assert.doesNotMatch(off, /https:\/\/github\.com/, 'clickable_citations off: no link');
});

test('Sources: an unreadable definition keeps its text, a page with its own "Sources" heading gets "Source references", a quote with backticks stays one code span, a page without footnotes is unchanged', () => {
  const t = convertWith('# T\n\nA.[^1] B.[^2] Undefined.[^9]\n\n## Sources\n\nOur own table.\n\n[^1]: not a citation at all\n[^2]: [pebble-api] a.ts:1-1 "uses `tick` and ``double``"\n', { evidence: 'documented-only' }, { manifest: MANIFEST });
  assert.match(t, /Undefined\.\[\^9\]/, 'a marker with no definition is left as written');
  assert.match(t, /\n## Source references\n\n1\. <a id="aik-src-1"><\/a>not a citation at all\n2\. /);
  assert.match(t, /<summary>Quoted text<\/summary><code>uses &#96;tick&#96; and &#96;&#96;double&#96;&#96;<\/code><\/details>/, 'backticks cannot start a code span');
  const plain = convertWith('# T\n\nNo footnotes here.\n', null);
  assert.doesNotMatch(plain, /Sources/);
  assert.equal(sourcesSection('# T\n\nText.\n'), '# T\n\nText.\n');
});

test('Sources: hostile quotes, paths and names are escaped as text, so nothing in them can close the row\'s <details> or add markup, links or code', () => {
  const hostile = [
    '</details><img src=x onerror=alert(1)>',
    '</details></li></ol><script>alert(1)</script>',
    '[x](javascript:alert(1)) **bold** `tick` <a href="https://evil.example">click</a>',
    '&lt;/details&gt;&lt;img src=x&gt; and &amp; and "q" and \'s\'',
  ];
  const body = ['# T', '', ...hostile.map((_, i) => `Claim ${i}.[^${i}]`), '', '## Evidence', '',
    ...hostile.map((q, i) => `[^${i}]: [pebble-api@2d462c2] src/<b>x${i}</b>/a.ts:1-2 "${q.replace(/"/g, '\\"')}"`)].join('\n');
  // what the pipeline does first: neutraliseMarkdown, then the Sources section
  const t = convertWith(body, { evidence: 'verified', verified_at: { date: '2026-10-20', commit: '2d462c2aa' } }, { manifest: MANIFEST });
  const rows = t.slice(t.indexOf('## Sources')).split('\n').filter((l) => /^\d+\. /.test(l));
  assert.equal(rows.length, hostile.length);
  const SAFE_TAGS = /<\/?(?:strong|code|details|summary|a|wbr)(?: class="aik-source-quote"| id="aik-src-\d+"| href="https:\/\/[^"<>]*")?>/g;
  rows.forEach((row, i) => {
    const bare = row.replace(SAFE_TAGS, '');
    assert.doesNotMatch(bare, /[<>]/, `row ${i}: only the tags aik writes are left: ${row}`);
    assert.equal((row.match(/<details /g) ?? []).length, 1, `row ${i}: one details element`);
    assert.equal((row.match(/<\/details>/g) ?? []).length, 1, `row ${i}: the quote cannot close it early`);
    assert.doesNotMatch(row, /<img|<script|href="javascript|href="https:\/\/evil/i, `row ${i}`);
    assert.doesNotMatch(bare, /\*\*bold\*\*|`tick`|\[x\]\(/, `row ${i}: no Markdown is active inside the quote`);
  });
  assert.match(rows[0], /<code>&#60;&#47;|<code>&lt;\/|<code>&#60;\/details&#62;/);
  assert.match(rows[0], /src\/&#60;b&#62;x0&#60;\/b&#62;\/a\.ts:1-2/, 'the path is escaped too');
  assert.doesNotMatch(t, /<b>x\d/, 'no markup from a path reaches the page');
});

test('the page header is one short line with the review details collapsed; the banner in the page body is replaced, and generated pages get no header', () => {
  const data = {
    title: 'T', summary: 's', evidence: 'verified', verified_at: { date: '2026-10-20', commit: '75319f4aaa' },
  };
  const probe = page('kb/flows/x.md', '# T\n\nBody.\n', data);
  data.verification = { verified_by: 'agent', date: '2026-11-18', claims_checked: 12, content_hash: reviewState(data, probe.body).hash };
  const body = ['# T', '', ...bannerText(data, '# T\n\nBody.\n'), '', 'Body.', ''].join('\n');
  const t = convertWith(body, data);
  assert.match(t, /^# T\n\n> Draft · agent-checked 18 Nov 2026 · source 75319f4\n\n<details class="aik-review-details"><summary>Review details<\/summary>\n\n- Human review: \*\*Not reviewed by a human\.\*\*[^\n]*\n- Second-agent check: \*\*Passed on 18 Nov 2026\*\* \(12 claims checked against their sources\)\.\n/m);
  assert.equal((t.match(/^> /gm) ?? []).length, 1, 'the body banner was replaced, not repeated');
  assert.doesNotMatch(t, /aik:status|Review status/);
  assert.deepEqual(siteHeaderLines(null, ''), []);
  assert.deepEqual(siteHeaderLines({ summary: 'only a summary' }, ''), []);
  const landing = convertPages([page('kb/index.md', '# Home\n\nHi.\n', { evidence: 'documented-only', summary: 's' })], { workspace: 'w', team: 'T', commit: 'c' });
  assert.doesNotMatch(landing.docs[0].text, /Review details|Draft/, 'the home page has no review header');
});

test('the default template registers a client module that previews a source row on hover and focus, and hides it on leave, blur and Escape', async () => {
  const { parseHTML } = await import('linkedom');
  const require = createRequire(import.meta.url);
  const config = readFile(path.join(BUNDLED, 'docusaurus.config.js'));
  assert.match(config, /clientModules: \[require\.resolve\('\.\/src\/client\/aik-sources\.js'\), require\.resolve\('\.\/src\/client\/aik-steps\.js'\)\]/);
  const mod = require(path.join(BUNDLED, 'src', 'client', 'aik-sources.js'));
  const { document, window } = parseHTML(`<html><body>
    <p>Claim.<a id="m" href="#aik-src-1">[1]</a> Other.<a id="n" href="#aik-src-9">[9]</a></p>
    <h2>Sources</h2>
    <ol><li><a id="aik-src-1"></a><strong>pebble-api</strong> · <a href="https://example.com/x">src/a.ts:1-2</a> · <details class="aik-source-quote"><summary>Quoted text</summary><code>charge(order)</code></details></li></ol>
  </body></html>`);
  const fire = (target, type, init = {}) => { const e = new window.Event(type, { bubbles: true }); Object.assign(e, init); target.dispatchEvent(e); };
  mod.init(document, null);
  const marker = document.getElementById('m');
  fire(marker, 'mouseover');
  const tip = document.getElementById('aik-source-preview');
  assert.ok(tip && !tip.hasAttribute('hidden'), 'shown on hover');
  assert.equal(tip.getAttribute('role'), 'tooltip');
  assert.equal(marker.getAttribute('aria-describedby'), 'aik-source-preview');
  assert.match(tip.textContent, /pebble-api · src\/a\.ts:1-2/);
  assert.match(tip.textContent, /charge\(order\)/);
  assert.doesNotMatch(tip.textContent, /Quoted text/, 'the toggle label is not part of the preview');
  fire(marker, 'mouseout');
  assert.ok(tip.hasAttribute('hidden') && !marker.hasAttribute('aria-describedby'), 'hidden on leave');
  fire(marker, 'focusin');
  assert.ok(!tip.hasAttribute('hidden'), 'shown on keyboard focus');
  fire(document, 'keydown', { key: 'Escape' });
  assert.ok(tip.hasAttribute('hidden'), 'Escape closes it');
  fire(marker, 'focusin');
  fire(marker, 'focusout');
  assert.ok(tip.hasAttribute('hidden'), 'hidden on blur');
  fire(document.getElementById('n'), 'focusin');
  assert.ok(tip.hasAttribute('hidden'), 'a marker whose row does not exist shows nothing');
});

test('the client module is idempotent and tidy: a second init replaces the first, a route change or a removed marker hides the preview, dispose removes everything', async () => {
  const { parseHTML } = await import('linkedom');
  const require = createRequire(import.meta.url);
  const mod = require(path.join(BUNDLED, 'src', 'client', 'aik-sources.js'));
  assert.equal(typeof mod.onRouteDidUpdate, 'function', 'Docusaurus calls onRouteDidUpdate after each navigation');
  const { document, window } = parseHTML(`<html><body>
    <p id="p">Claim.<a id="m" href="#aik-src-1">[1]</a></p>
    <ol><li><a id="aik-src-1"></a><strong>repo</strong> · a.ts:1 · <details class="aik-source-quote"><summary>Quoted text</summary><code>q</code></details></li></ol>
  </body></html>`);
  const fire = (target, type) => target.dispatchEvent(new window.Event(type, { bubbles: true }));
  const first = mod.init(document, null);
  const second = mod.init(document, null); // a hot reload or a second import
  assert.notEqual(first, second);
  fire(document.getElementById('m'), 'mouseover');
  assert.equal(document.querySelectorAll('#aik-source-preview').length, 1, 'one popover, not one per init');
  const tip = document.getElementById('aik-source-preview');
  assert.ok(!tip.hasAttribute('hidden'));
  mod.onRouteDidUpdate();
  assert.ok(tip.hasAttribute('hidden') && !document.getElementById('m').hasAttribute('aria-describedby'), 'a route change hides it');
  fire(document.getElementById('m'), 'focusin');
  document.getElementById('p').remove(); // navigation removed the marker while the preview was open
  fire(document, 'scroll');
  assert.ok(tip.hasAttribute('hidden'), 'a detached marker closes the preview');
  second.dispose();
  assert.equal(document.getElementById('aik-source-preview'), null, 'dispose removes the popover');
  const again = mod.init(document, null);
  again.dispose();
  assert.equal(document.__aikSourcePreview, undefined, 'dispose clears the sentinel');
});

test('links: to another published page they point at its new place; to one that is not published they become plain text and are counted; code, external links and images are left alone', () => {
  const a = page('kb/system/map.md', '# Map\n\nSee [the glossary](../glossary.md#terms), [the reading path](../../roles/developer.md), [`kb/`](../index.md), [not there](../delivery/overview.md) and [out](https://example.invalid/x) and ![pic](../img.png) and `[code](../glossary.md)`.\n\n```md\n[fenced](../glossary.md)\n```\n');
  const pages = [page('kb/index.md', '# Home\n\nHi.\n'), page('kb/glossary.md', '# Glossary\n'), page('roles/developer.md', '# Developer\n'), a];
  const { docs, unresolved } = convertPages(pages, { workspace: 'w', team: 'T', commit: 'c', date: '2026-11-16' });
  const map = docs.find((d) => d.path === 'system/map.md').text;
  assert.match(map, /\[the glossary\]\(\.\.\/glossary\.md#terms\)/);
  assert.match(map, /\[the reading path\]\(\.\.\/roles\/developer\.md\)/);
  assert.match(map, /\[`kb\/`\]\(\.\.\/index\.md\)/, 'a link whose text is code is still rewritten');
  assert.doesNotMatch(map, /\]\(\.\.\/delivery\/overview\.md\)/);
  assert.match(map, /, not there and /);
  assert.match(map, /\[out\]\(https:\/\/example\.invalid\/x\)/);
  assert.match(map, /!\[pic\]\(\.\.\/img\.png\)/);
  assert.match(map, /`\[code\]\(\.\.\/glossary\.md\)`/);
  assert.match(map, /\[fenced\]\(\.\.\/glossary\.md\)/, 'inside a fence nothing is rewritten');
  assert.deepEqual(unresolved.map((u) => u.href), ['../delivery/overview.md']);
  assert.deepEqual(docs.map((d) => d.path).sort(), ['glossary.md', 'index.md', 'roles/developer.md', 'system/map.md']);
});

test('unpublished placeholders become plain text with a note on roles and the home page', () => {
  const role = page('roles/developer.md', '# Developer\n\n1. [orientation](../kb/orientation.md)\n2. [delivery](../kb/delivery/overview.md)\n');
  const pages = [
    page('kb/index.md', '# Home\n\n- [Delivery](delivery/overview.md) - Ops _(not filled in yet)_\n'),
    page('kb/orientation.md', '# Orientation\n'),
    page('roles/developer.md', role.body, role.data, role.title),
  ];
  const left = [{ rel: 'kb/delivery/overview.md', why: 'placeholder (not filled in yet)' }];
  const { docs, unresolved } = convertPages(pages, { workspace: 'w', team: 'T', commit: 'c', left });
  const dev = docs.find((d) => d.path === 'roles/developer.md').text;
  assert.match(dev, /\[orientation\]\(\.\.\/orientation\.md\)/);
  assert.match(dev, /delivery \(not filled in yet\)/);
  assert.doesNotMatch(dev, /\]\(\.\.\/delivery\/overview\.md\)/);
  const home = docs.find((d) => d.path === 'index.md').text;
  assert.match(home, /Delivery \(not filled in yet\)/);
  assert.doesNotMatch(home, /\]\(delivery\/overview\.md\)/);
  assert.equal(unresolved.length, 2);
  assert.deepEqual(findBrokenInternalLinks(docs), []);
});

test('after conversion every internal link targets a generated page; a leftover markdown link refuses publish', () => {
  const badDocs = [{ path: 'index.md', text: '---\nid: index\n---\nSee [nowhere](./missing.md).\n' }];
  assert.deepEqual(findBrokenInternalLinks(badDocs), [{ from: 'docs/index.md', href: './missing.md' }]);
  assert.throws(() => assertConvertedDocLinks(badDocs), /do not resolve to a published page/);
  const { docs } = convertPages([page('kb/index.md', '# Home\n'), page('kb/b.md', '# B\n')], { workspace: 'w', team: 'T', commit: 'c' });
  assert.deepEqual(findBrokenInternalLinks(docs), []);
});

test('a front page is made when kb/index.md is not published, the home page has slug /, and two pages cannot land on one path', () => {
  const { docs } = convertPages([page('kb/glossary.md', '# Glossary\n')], { workspace: 'w', team: 'Acme', commit: 'c' });
  const home = docs.find((d) => d.path === 'index.md');
  assert.match(home.text, /slug: \//);
  assert.match(home.text, /# Acme knowledge base\n\n- \[Glossary\]\(glossary\.md\)/);
  assert.equal(docPathOf('kb/index.md'), 'index.md');
  assert.equal(docPathOf('roles/qa.md'), 'roles/qa.md');
  assert.equal(docPathOf('work/PEB-1/story.md'), 'work/PEB-1/story.md');
  assert.throws(() => convertPages([page('kb/roles/x.md', '# X\n'), page('roles/x.md', '# Y\n')].map((p) => ({ ...p, rel: p.rel === 'kb/roles/x.md' ? 'kb/x.md' : p.rel })).concat(page('kb/x.md', '# Z\n')), { workspace: 'w', team: 'T', commit: 'c' }), /two pages would both be published/);
});

test('the sidebar: home first, the knowledge base in the order kb/index.md lists it with folders as categories, then any other published folder as its own category', () => {
  const index = page('kb/index.md', '# Home\n\n- [Glossary](glossary.md)\n- [Orientation](orientation.md)\n- [Map](system/map.md)\n');
  const pages = [
    index, page('kb/zebra.md', '# Z\n'), page('kb/orientation.md', '# O\n'), page('kb/glossary.md', '# G\n'),
    page('kb/system/map.md', '# M\n'), page('kb/system/deep/x.md', '# X\n'), page('kb/decisions/0001-queue.md', '# D\n'),
    page('roles/qa.md', '# QA\n'), page('roles/developer.md', '# Dev\n'), page('roles/zz-extra.md', '# E\n'),
    page('work/PEB-1/story.md', '# S\n'), page('findings/F-0001.md', '# F\n'),
  ];
  const s = buildSidebar(pages);
  assert.equal(s[0], 'index');
  const kb = s[1];
  assert.deepEqual([kb.type, kb.label], ['category', 'Knowledge base']);
  assert.deepEqual(kb.items.slice(0, 3), ['glossary', 'orientation', 'zebra'], 'index order first, the rest by name');
  assert.deepEqual(kb.items[3], { type: 'category', label: 'Decisions', collapsed: true, items: ['decisions/0001-queue'] });
  assert.deepEqual(kb.items[4], { type: 'category', label: 'System', collapsed: true, items: ['system/map', { type: 'category', label: 'Deep', collapsed: true, items: ['system/deep/x'] }] });
  assert.deepEqual(s.slice(2).map((c) => c.label), ['Work', 'Findings', 'Roles'], 'no Reading paths category; roles/ is a plain folder');
  assert.deepEqual(s[4], { type: 'category', label: 'Roles', collapsed: true, items: ['roles/qa', 'roles/developer', 'roles/zz-extra'].sort() });
  assert.deepEqual(buildSidebar([page('kb/index.md', '# H\n')]), ['index']);
});

test('the settings file: title and footer from the team, the Pages address from the git remote (https, ssh, scp-style, .git or not), the site root for <owner>.github.io, localhost for a preview', () => {
  const base = { team: 'Pebble Pizza', workspace: 'pebble-aik', commit: 'abc1234', date: '2026-11-16' };
  for (const remote of ['https://github.com/Acme/Pebble-AIK.git', 'git@github.com:acme/pebble-aik.git', 'ssh://git@github.com/acme/pebble-aik', 'https://tok@github.com/acme/pebble-aik/']) {
    const s = siteSettings({ ...base, remote, mode: 'deploy' });
    assert.deepEqual([s.url, s.baseUrl, s.organizationName, s.projectName], ['https://acme.github.io', '/pebble-aik/', 'acme', 'pebble-aik'], remote);
    assert.equal(s.title, 'Pebble Pizza knowledge base');
    assert.match(s.footer, /Generated by aik from the pebble-aik workspace at commit abc1234 on 2026-11-16\. This is a copy: edit the workspace, not this site\./);
    assert.equal(s.generated, '2026-11-16');
  }
  assert.equal(siteSettings({ ...base, remote: 'git@github.com:acme/acme.github.io.git', mode: 'deploy' }).baseUrl, '/');
  const local = siteSettings({ ...base, remote: 'git@github.com:acme/pebble-aik.git', mode: 'local' });
  assert.deepEqual([local.url, local.baseUrl, local.organizationName], ['http://localhost:3000', '/', 'acme']);
  assert.equal(siteSettings({ ...base, remote: '', mode: 'local' }).projectName, 'pebble-aik', 'no remote: still builds a preview');
  assert.equal(siteSettings({ ...base, remote: '', mode: 'deploy' }), null);
  assert.equal(siteSettings({ ...base, remote: 'https://gitlab.com/acme/x.git', mode: 'deploy' }), null, 'GitHub Pages needs a github.com repository');
});

// ---- the template ------------------------------------------------------------------------------------------------------------------

test('the bundled default template meets the contract, includes Mermaid, and pins what it depends on', () => {
  assert.deepEqual(templateProblems(BUNDLED), []);
  const pkg = JSON.parse(readFile(path.join(BUNDLED, 'package.json')));
  assert.match(pkg.scripts.build, /docusaurus build/);
  for (const dep of ['@docusaurus/core', '@docusaurus/preset-classic', '@docusaurus/theme-mermaid']) assert.match(pkg.dependencies[dep], /^\d+\.\d+\.\d+$/, `${dep} is pinned`);
  const cfg = readFile(path.join(BUNDLED, 'docusaurus.config.js'));
  assert.match(cfg, /format: 'md'/);
  assert.match(cfg, /mermaid: true/);
  assert.match(cfg, /aik-site\.json/);
  assert.match(readFile(path.join(BUNDLED, 'sidebars.js')), /sidebars\.generated\.json/);
  assert.ok(fs.existsSync(path.join(BUNDLED, 'static', '.nojekyll')));
  assert.ok(!fs.existsSync(path.join(BUNDLED, 'node_modules')));
});

test('template validation only hard-requires what npm needs to build; integrated templates pass; unbuildable ones get a specific list', () => {
  const dir = tmp('tpl-');
  let problems = templateProblems(dir);
  assert.equal(problems.length, 2, problems.join('\n'));
  assert.match(problems.join('\n'), /package\.json is missing or is not valid JSON/);
  assert.match(problems.join('\n'), /no docusaurus\.config file/);
  write(path.join(dir, 'package.json'), JSON.stringify({ name: 'x', scripts: {}, dependencies: {} }));
  write(path.join(dir, 'docusaurus.config.js'), 'module.exports = { markdown: { format: "mdx" } };\n');
  problems = templateProblems(dir);
  const all = problems.join('\n');
  assert.match(all, /no "build" script/);
  assert.match(all, /does not depend on @docusaurus\/core/);
  assert.match(all, /has no docs plugin/);
  assert.throws(() => assertTemplate(dir, 'the template acme/x'), /the template acme\/x cannot be used for aik publish site:\n {2}- [\s\S]*\nNeeds a Docusaurus 3 project/);
  // a good one: the bundled default copied elsewhere
  const good = tmp('tpl-good-');
  fs.cpSync(BUNDLED, good, { recursive: true });
  assert.deepEqual(templateProblems(good), []);
  fs.symlinkSync('/etc/hosts', path.join(good, 'link'));
  assert.match(templateProblems(good).join('\n'), /link is a symbolic link/);
  assert.match(templateProblems(path.join(dir, 'nope')).join('\n'), /is not a folder/);
});

/** A stock Docusaurus classic project without aik hooks (no generated sidebar file, MDX, docs under /docs). */
function vanillaTemplate(dir, { configName = 'docusaurus.config.js', docsPath = 'docs', sidebars = true } = {}) {
  write(path.join(dir, 'package.json'), JSON.stringify({
    name: 'vanilla',
    scripts: { build: 'docusaurus build' },
    dependencies: { '@docusaurus/core': '3.10.2', '@docusaurus/preset-classic': '3.10.2' },
  }));
  const side = sidebars ? "sidebarPath: './sidebars.js', " : '';
  const cfg = `module.exports = {
  presets: [['classic', { docs: { path: '${docsPath}', ${side}routeBasePath: 'docs' }, blog: false }]],
  markdown: { format: 'mdx' },
};\n`;
  write(path.join(dir, configName), cfg);
  if (sidebars) write(path.join(dir, 'sidebars.js'), "module.exports = { tutorialSidebar: [{ type: 'autogenerated', dirName: '.' }] };\n");
}

test('sanitizeDocusaurusConfig drops unknown top-level keys (for example docs) into customFields and maps markdown.hooks', () => {
  const { picked, customFields, markdown, onBrokenMarkdownLinks } = sanitizeDocusaurusConfig({
    title: 'U',
    docs: { sidebar: {} },
    markdown: { format: 'mdx', hooks: { onBrokenMarkdownLinks: 'log' }, mermaid: true },
    presets: [],
  });
  assert.equal(picked.title, 'U');
  assert.deepEqual(customFields.docs, { sidebar: {} });
  assert.equal(markdown.format, 'md');
  assert.equal(markdown.mermaid, true);
  assert.equal(onBrokenMarkdownLinks, 'log');
  assert.ok(!('hooks' in markdown));
});

test('isBenignNpmOutputLine ignores minimum-release-age npm project config warnings', () => {
  assert.ok(isBenignNpmOutputLine('npm warn Unknown project config "minimum-release-age". This will stop working in the next major version of npm.'));
  assert.ok(!isBenignNpmOutputLine('npm ERR! code ELIFECYCLE'));
});

test('aik adapts a plain Docusaurus template in the staging folder: custom docs path, .ts config, missing sidebars', () => {
  const docs = [{ path: 'index.md', text: '---\nid: "index"\n---\n# Home\n' }];
  const settings = { title: 'T', tagline: 'tg', url: 'http://localhost:3000', baseUrl: '/', organizationName: 'o', projectName: 'p', footer: 'f', workspace: 'w', team: 't', commit: 'c', generated: '2026-11-17' };
  const sidebar = ['index'];

  const customDocs = tmp('tpl-custom-docs-');
  vanillaTemplate(customDocs, { docsPath: 'kb-pages' });
  assert.equal(detectDocsPath(fs.readFileSync(path.join(customDocs, 'docusaurus.config.js'), 'utf8')), 'kb-pages');
  const out1 = tmp('site-custom-docs-');
  assembleSite(out1, customDocs, { docs, sidebar, settings });
  assert.equal(readFile(path.join(out1, 'kb-pages', 'index.md')), docs[0].text);
  assert.ok(fs.existsSync(path.join(out1, 'docusaurus.config.aik-user.js')));
  const wrapped = readFile(path.join(out1, 'docusaurus.config.js'));
  assert.match(wrapped, /markdown\.format = 'md'/);
  assert.match(wrapped, /routeBasePath = '\/'/);
  assert.match(wrapped, /onBrokenMarkdownLinks = markdownIn\.hooks/);
  assert.match(wrapped, /customFields:\s*\{/);
  assert.match(wrapped, /aik:\s*\{/);
  assert.deepEqual(JSON.parse(readFile(path.join(out1, 'sidebars.generated.json'))), ['index']);
  assert.ok(fs.existsSync(path.join(out1, '.aik', 'aik-sidebars.cjs')));

  const tsTpl = tmp('tpl-ts-');
  vanillaTemplate(tsTpl, { configName: 'docusaurus.config.ts' });
  fs.rmSync(path.join(tsTpl, 'sidebars.js'));
  const out2 = tmp('site-ts-');
  assembleSite(out2, tsTpl, { docs, sidebar, settings });
  assert.ok(fs.existsSync(path.join(out2, 'docusaurus.config.aik-user.ts')));
  assert.match(readFile(path.join(out2, 'docusaurus.config.ts')), /import site from '\.\/aik-site\.json'/);

  const integrated = tmp('tpl-int-');
  fs.cpSync(BUNDLED, integrated, { recursive: true });
  assert.ok(analyseTemplate(integrated).integrated);
  const out3 = tmp('site-int-');
  assembleSite(out3, integrated, { docs, sidebar, settings });
  assert.ok(!fs.existsSync(path.join(out3, 'docusaurus.config.aik-user.js')), 'bundled default is already integrated');
});

test('a template with no docs plugin is refused with what to add, not a generic contract failure', () => {
  const dir = tmp('tpl-no-docs-');
  write(path.join(dir, 'package.json'), JSON.stringify({ name: 'x', scripts: { build: 'docusaurus build' }, dependencies: { '@docusaurus/core': '3.0.0' } }));
  write(path.join(dir, 'docusaurus.config.js'), 'module.exports = { themeConfig: {} };\n');
  const problems = templateProblems(dir);
  assert.equal(problems.length, 1);
  assert.match(problems[0], /has no docs plugin/);
  assert.throws(() => assertTemplate(dir, 'folder x'), /cannot be used for aik publish site/);
  assert.throws(() => assertTemplate(dir, 'folder x'), (err) => !/template contract/.test(err.message));
});

test('a template choice: default, owner/name, a git address or a folder; recorded in aik.config.yaml in the shape the schema allows', () => {
  const ws = copyDemo();
  fs.mkdirSync(path.join(ws, 'my-template'));
  assert.equal(parseChoice('', ws), 'default');
  assert.equal(parseChoice('default', ws), 'default');
  assert.deepEqual(parseChoice('acme/site-template', ws), { repo: 'acme/site-template' });
  assert.deepEqual(parseChoice('git@github.com:acme/site-template.git', ws), { repo: 'git@github.com:acme/site-template.git' });
  assert.deepEqual(parseChoice('https://github.com/acme/site-template.git', ws), { repo: 'https://github.com/acme/site-template.git' });
  assert.deepEqual(parseChoice('../elsewhere', ws), { path: '../elsewhere' });
  assert.deepEqual(parseChoice('my-template', ws), { path: 'my-template' }, 'a folder that exists wins over owner/name');
  assert.throws(() => parseChoice('not a template', ws), /is not a template/);
  assert.throws(() => parseChoice('--help', ws), /is not a template/);
  for (const choice of ['default', { repo: 'acme/site-template', commit: '3f2a9c1' }, { path: '../my-template' }]) {
    recordTemplate(ws, choice);
    const cfg = loadConfig(ws);
    assert.deepEqual(cfg.publish.find((e) => e.target === 'site').template, choice);
    assert.equal(cfg.publish.filter((e) => e.target === 'site').length, 1, 'one site entry, updated in place');
  }
  assert.match(readFile(path.join(ws, 'aik.config.yaml')), /^schema_version:/m, 'the rest of the config is kept');
  assert.throws(() => recordTemplate(ws, { repo: 'a/b', commit: 'not-a-sha' }), /would leave aik\.config\.yaml invalid/);
  assert.deepEqual(loadConfig(ws).publish.find((e) => e.target === 'site').template, { path: '../my-template' }, 'a refused record changes nothing');
});

test('a template repository is cloned with git into the aik home and pinned to a commit; a later commit does not move the pin; a credential in the address is refused', () => {
  const home = tmp('aik-home-');
  const env = { AIK_HOME: home };
  const upstream = path.join(tmp('upstream-'), 'site-template');
  fs.cpSync(BUNDLED, upstream, { recursive: true });
  g(path.dirname(upstream), 'init', '-q', upstream);
  g(upstream, 'add', '-A');
  g(upstream, 'commit', '-q', '-m', 'first');
  const first = g(upstream, 'rev-parse', 'HEAD');
  const ws = copyDemo();
  const a = materialiseTemplate(ws, { repo: `file://${upstream}` }, { env });
  assert.equal(a.choice.commit, first, 'the first time: the current head, to be recorded');
  assert.ok(a.dir.startsWith(path.join(home, 'templates')), 'cloned under the aik home, never into the workspace');
  assert.deepEqual(templateProblems(a.dir), []);
  write(path.join(upstream, 'README.md'), 'changed upstream\n');
  g(upstream, 'commit', '-q', '-am', 'second');
  const b = materialiseTemplate(ws, a.choice, { env });
  assert.equal(b.choice.commit, first, 'pinned: the next run uses the recorded commit');
  assert.notEqual(readFile(path.join(b.dir, 'README.md')), 'changed upstream\n');
  const second = g(upstream, 'rev-parse', 'HEAD');
  const c = materialiseTemplate(ws, { repo: `file://${upstream}`, commit: second }, { env });
  assert.equal(readFile(path.join(c.dir, 'README.md')), 'changed upstream\n', 'a commit pinned later is fetched and used');
  assert.throws(() => materialiseTemplate(ws, { repo: `file://${upstream}`, commit: 'f'.repeat(40) }, { env }), /has no commit f{40}, the one this workspace pinned/);
  assert.throws(() => materialiseTemplate(ws, { repo: 'https://user:secret@github.com/acme/t.git' }, { env }), /carries a user name, password or token; aik never stores one/);
  assert.throws(() => materialiseTemplate(ws, { path: 'no-such-folder' }, { env }), /the template folder no-such-folder does not exist/);
});

// ---- assembling and building ---------------------------------------------------------------------------------------------------------

test('the working folder: only what aik writes is replaced, node_modules is kept so npm install runs once, a folder aik did not make is never reused', () => {
  const ws = copyDemo();
  const out = tmp('site-out-');
  const { run, calls } = fakeRun();
  const docs = [{ path: 'index.md', text: '---\nid: "index"\n---\n# Home\n' }];
  const settings = { title: 'T', url: 'http://localhost:3000', baseUrl: '/', organizationName: 'o', projectName: 'p', footer: 'f' };
  const dir = siteDir(ws, out);
  assembleSite(dir, BUNDLED, { docs, sidebar: ['index'], settings });
  assert.ok(fs.existsSync(path.join(dir, '.aik-publish')));
  assert.equal(readFile(path.join(dir, 'docs', 'index.md')), docs[0].text, 'the sample page of the template is gone, aik\'s is there');
  assert.deepEqual(JSON.parse(readFile(path.join(dir, 'sidebars.generated.json'))), ['index']);
  assert.equal(JSON.parse(readFile(path.join(dir, 'aik-site.json'))).title, 'T');
  assert.ok(fs.existsSync(path.join(dir, 'docusaurus.config.js')) && fs.existsSync(path.join(dir, 'static', '.nojekyll')));
  const first = buildSite(dir, { run });
  assert.equal(first.installed, true);
  assert.deepEqual(calls, ['npm install --no-audit --no-fund', 'npm run build']);
  write(path.join(dir, 'docs', 'stale.md'), 'old');
  assembleSite(dir, BUNDLED, { docs, sidebar: ['index'], settings });
  assert.ok(!fs.existsSync(path.join(dir, 'docs', 'stale.md')), 'what an earlier run wrote is replaced');
  assert.ok(fs.existsSync(path.join(dir, 'node_modules')), 'node_modules is kept');
  assert.ok(!fs.existsSync(path.join(dir, 'build')), 'the old build is dropped before a new one');
  const second = buildSite(dir, { run });
  assert.equal(second.installed, false, 'the template did not change: no second install');
  assert.deepEqual(calls.slice(2), ['npm run build']);
  // a template whose package.json changed installs again
  fs.cpSync(BUNDLED, path.join(tmp('t2-'), 'x'), { recursive: true });
  const other = tmp('tpl2-');
  fs.cpSync(BUNDLED, other, { recursive: true });
  write(path.join(other, 'package.json'), readFile(path.join(other, 'package.json')).replace('"0.0.0"', '"0.0.1"'));
  assembleSite(dir, other, { docs, sidebar: ['index'], settings });
  assert.equal(buildSite(dir, { run }).installed, true);
  // somebody else's folder
  const mine = tmp('mine-');
  write(path.join(mine, 'precious.txt'), 'keep');
  assert.throws(() => siteDir(ws, mine), /already has files that a publish did not create/);
  assert.equal(readFile(path.join(mine, 'precious.txt')), 'keep');
  for (const bad of ['kb', 'roles', '.', 'sources/x', 'scripts', '.aik/skills', '.aik', '.aik/publishers/docusaurus']) assert.throws(() => siteDir(ws, bad), /part of the workspace itself/, bad);
  assert.equal(siteDir(ws, undefined), path.join(ws, '.aik', 'site'));
  assert.equal(siteDir(ws, '_preview'), path.join(ws, '_preview'));
});

test('a failing npm is reported with the tail of its output, a missing npm says what to install, and Docusaurus warnings are picked out', () => {
  const dir = tmp('site-fail-');
  assembleSite(dir, BUNDLED, { docs: [{ path: 'index.md', text: '# H\n' }], sidebar: ['index'], settings: { title: 'T', url: 'u', baseUrl: '/', organizationName: 'o', projectName: 'p', footer: 'f' } });
  const failing = (cmd, args) => (args[0] === 'install' ? { status: 0, stdout: '', stderr: '' } : { status: 1, stdout: 'x\n'.repeat(50), stderr: 'Module not found: Error: Can\'t resolve \'left-pad\'' });
  assert.throws(() => buildSite(dir, { run: failing }), /the site build failed \(npm run build\);[\s\S]*Can't resolve 'left-pad'/);
  fs.rmSync(path.join(dir, 'node_modules'), { recursive: true, force: true });
  assert.throws(() => buildSite(dir, { run: () => ({ status: null, error: Object.assign(new Error('x'), { code: 'ENOENT' }), stdout: '', stderr: '' }) }), /npm is not installed or not on PATH \(install Node\.js 20 or newer/);
  assert.throws(() => buildSite(dir, { run: (c, a) => ({ status: 1, stdout: '', stderr: 'ERESOLVE could not resolve' }) }), /npm install failed: ERESOLVE/);
  const warnings = buildWarnings(['[WARNING] The `siteConfig.onBrokenMarkdownLinks` config option is deprecated', 'x', '[WARNING] Docusaurus found broken links!', '- Broken link on source page path = /a:', '   -> linking to nope.md (resolved as: /nope.md)', 'Please migrate and move this option'].join('\n'));
  assert.deepEqual(warnings, ['Docusaurus found broken links!', 'broken link -> linking to nope.md (resolved as: /nope.md) (- Broken link on source page path = /a:)']);
  const noIndex = (c, a) => ({ status: 0, stdout: '', stderr: '' });
  fs.rmSync(path.join(dir, 'node_modules'), { recursive: true, force: true });
  assert.throws(() => buildSite(dir, { run: noIndex }), /finished without build\/index\.html/);
});

test('aik publish site: a team that lists roles/ in include gets a plain Roles folder, with no reading-paths UI', () => {
  const ws = copyDemo();
  g(ws, 'init', '-q');
  edit(ws, 'aik.config.yaml', 'publish: []', 'publish:\n  - target: site\n    include: [kb/**, roles/**]');
  const npm = npmStub();
  const r = publish(ws, ['site'], { env: { ...process.env, ...npm.env } });
  assert.equal(r.status, 0, r.stderr + r.stdout);
  const dir = path.join(ws, '.aik', 'site');
  assert.ok(fs.existsSync(path.join(dir, 'docs', 'roles', 'developer.md')));
  const sidebar = JSON.parse(readFile(path.join(dir, 'sidebars.generated.json')));
  const roles = sidebar.find((x) => typeof x === 'object' && x.label === 'Roles');
  assert.ok(roles && roles.collapsed === true && roles.items.includes('roles/developer'));
  assert.doesNotMatch(readFile(path.join(dir, 'docs', 'index.md')), /reading path|by role/i);
  assert.ok(!JSON.stringify(JSON.parse(readFile(path.join(dir, 'aik-site.json')))).match(/reading/i));
});

// ---- the command ------------------------------------------------------------------------------------------------------------------

test('aik publish site: builds the demo into .aik/site with the bundled template, keeps it out of git, prints how to look at it, and pushes nothing', () => {
  const ws = copyDemo();
  g(ws, 'init', '-q');
  const npm = npmStub();
  const r = publish(ws, ['site'], { env: { ...process.env, ...npm.env } });
  assert.equal(r.status, 0, r.stderr + r.stdout);
  const dir = path.join(ws, '.aik', 'site');
  assert.ok(fs.existsSync(path.join(dir, 'build', 'index.html')));
  assert.deepEqual(npm.calls().map((c) => c.replace(dir, '<site>')), ['<site> install --no-audit --no-fund', '<site> run build']);
  const settings = JSON.parse(readFile(path.join(dir, 'aik-site.json')));
  assert.deepEqual([settings.title, settings.url, settings.baseUrl], ['Pebble Pizza knowledge base', 'http://localhost:3000', '/']);
  const docs = fs.readdirSync(path.join(dir, 'docs'), { recursive: true }).filter((f) => f.endsWith('.md')).sort();
  assert.ok(docs.includes('index.md') && docs.includes(path.join('flows', 'place-order.md')));
  assert.ok(!docs.some((f) => f.startsWith('roles')), 'roles/ is not published by default');
  assert.doesNotMatch(readFile(path.join(dir, 'docs', 'index.md')), /reading path/i);
  assert.match(readFile(path.join(dir, 'docs', 'index.md')), /## Ask in Cursor\n\nRun `\/aik ask <your question>`/);
  assert.ok(!JSON.stringify(JSON.parse(readFile(path.join(dir, 'aik-site.json')))).match(/reading/i), 'no reading-paths navbar item');
  assert.ok(!JSON.stringify(JSON.parse(readFile(path.join(dir, 'sidebars.generated.json')))).match(/reading|roles\//i), 'no role entries in the sidebar');
  assert.ok(docs.includes('open-questions.md') && docs.includes('doc-vs-code.md'), 'open-questions and doc-vs-code publish by default');
  const order = readFile(path.join(dir, 'docs', 'flows', 'place-order.md'));
  assert.match(order, /^# Placing an order\n\n> Draft · not agent-checked · source 75319f4\n\n<details class="aik-review-details">/m, 'compact header under the title');
  assert.doesNotMatch(order, /Review status\./);
  assert.doesNotMatch(order, /\*\*Verified\*\* · checked 2026-10-20/);
  assert.match(order, /```mermaid\nsequenceDiagram/);
  assert.match(order, /\n## Sources\n\n1\. <a id="aik-src-1"><\/a><strong>pebble-api<\/strong> · /);
  assert.doesNotMatch(order, /^\[\^\d+\]: /m);
  for (const f of docs.filter((d) => d.endsWith('.md'))) assert.doesNotMatch(readFile(path.join(dir, 'docs', f)), /not found/i, `${f}: no "not found" text`);
  const sidebar = JSON.parse(readFile(path.join(dir, 'sidebars.generated.json')));
  assert.equal(sidebar[0], 'index');
  assert.match(r.stdout, /Built \d+ page\(s\) into .*\.aik\/site\/build with Docusaurus \(the bundled default template\)/);
  assert.match(r.stdout, /To look at it: cd .*\.aik\/site && npm run serve {3}\(then open http:\/\/localhost:3000\), or run: aik publish site --serve/);
  assert.match(r.stdout, /This is a local preview only: nothing was pushed and no repository setting was changed\./);
  assert.match(r.stdout, /NOTE: On most GitHub plans a GitHub Pages site is public even when the repository is private\./);
  assert.match(r.stdout, /note: no site template is chosen for this workspace, so the bundled default is used/);
  assert.equal(spawnSync('git', ['-C', ws, 'check-ignore', '-q', '.aik/site/'], {}).status, 0, 'this clone ignores the build folder');
  assert.doesNotMatch(readFile(path.join(ws, 'aik.config.yaml')), /target: site/, 'no choice was made, so none is recorded');
  // a second run reuses node_modules
  const again = publish(ws, ['site'], { env: { ...process.env, ...npm.env } });
  assert.equal(again.status, 0, again.stderr);
  assert.equal(npm.calls().filter((c) => /install/.test(c)).length, 1);
});

test('the first publish at a terminal asks for a template once and records it; the flag records one without a terminal; a template that breaks the contract is refused and not recorded', async () => {
  const ws = copyDemo();
  const { run } = fakeRun();
  const asked = [];
  const out = [];
  const options = (extra = {}) => ({ out: (s) => out.push(s), run, isTty: () => true, ask: async (q) => { asked.push(q); return ''; }, ...extra });
  const go = (argv, o) => runPublish(['site', '--workspace', ws, '--out', path.join(ws, '..', 'site-out'), ...argv], o);
  assert.equal(await go([], options()), 0);
  assert.equal(asked.length, 1);
  assert.match(asked[0], /No site template is chosen for this workspace yet\..*A template is code: npm runs it while the site builds, so only use one you trust\.\nTemplate \(Enter = the bundled default\): $/s);
  assert.deepEqual(loadConfig(ws).publish.find((e) => e.target === 'site').template, 'default');
  assert.equal(await go([], options()), 0);
  assert.equal(asked.length, 1, 'asked once, not every time');
  // without a terminal and without a choice: the default, nothing recorded
  const ws2 = copyDemo();
  const quiet = [];
  assert.equal(await runPublish(['site', '--workspace', ws2, '--out', path.join(ws2, '..', 'site2')], { out: (s) => quiet.push(s), run, isTty: () => false, ask: async () => { throw new Error('must not ask'); } }), 0);
  assert.ok(!/target: site/.test(readFile(path.join(ws2, 'aik.config.yaml'))));
  // the flag
  const good = tmp('tpl-flag-');
  fs.cpSync(BUNDLED, good, { recursive: true });
  const ws3 = copyDemo();
  const o3 = [];
  assert.equal(await runPublish(['site', '--workspace', ws3, '--out', path.join(ws3, '..', 'site3'), '--template', good], { out: (s) => o3.push(s), run, isTty: () => false }), 0);
  assert.deepEqual(loadConfig(ws3).publish.find((e) => e.target === 'site').template, { path: good });
  assert.ok(o3.some((l) => /A template is code: npm runs it while the site builds, so only use one you trust\./.test(l)));
  // a template that fails the contract: refused, nothing built, nothing recorded
  const bad = tmp('tpl-bad-');
  write(path.join(bad, 'package.json'), '{}');
  const ws4 = copyDemo();
  await assert.rejects(() => runPublish(['site', '--workspace', ws4, '--out', path.join(ws4, '..', 'site4'), '--template', bad], { out: () => {}, run, isTty: () => false }), /cannot be used for aik publish site:\n {2}- .*no "build" script/s);
  assert.ok(!/target: site/.test(readFile(path.join(ws4, 'aik.config.yaml'))));
  assert.ok(!fs.existsSync(path.join(ws4, '..', 'site4')));
});

test('site is refused until the knowledge base lints clean, and builds nothing', () => {
  const ws = copyDemo();
  edit(ws, 'kb/glossary.md', '# Glossary', '# Glossary\n\nA token: ghp_abcdefghijklmnopqrstuvwxyz0123456789ABCD\n');
  const npm = npmStub();
  const r = publish(ws, ['site'], { env: { ...process.env, ...npm.env } });
  assert.equal(r.status, 1);
  assert.match(r.stderr, /does not lint clean/);
  assert.deepEqual(npm.calls(), []);
  assert.ok(!fs.existsSync(path.join(ws, '.aik', 'site')));
});

test('raw HTML in a page cannot reach the site: it is shown as text, and braces and angle brackets do not break the build input', () => {
  const ws = copyDemo();
  edit(ws, 'kb/system/map.md', 'Maps `POST /orders` to `placeOrder` in checkout.', 'Maps `POST /orders` to <script>alert(1)</script> <img src=x onerror=alert(2)> {not: jsx} in checkout.');
  const npm = npmStub();
  const r = publish(ws, ['site'], { env: { ...process.env, ...npm.env } });
  assert.equal(r.status, 0, r.stderr + r.stdout);
  const md = readFile(path.join(ws, '.aik', 'site', 'docs', 'system', 'map.md'));
  assert.doesNotMatch(md, /<script|<img/);
  assert.match(md, /&lt;script>alert\(1\)/);
  assert.match(md, /\{not: jsx\}/);
});

// ---- deploying ---------------------------------------------------------------------------------------------------------------------------

test('--deploy only runs at a terminal: without one it stops before anything is read or built', () => {
  const ws = copyDemo();
  const npm = npmStub();
  const r = publish(ws, ['site', '--deploy'], { env: { ...process.env, ...npm.env } });
  assert.equal(r.status, 1);
  assert.match(r.stderr, /--deploy puts the site on the internet, so it only runs in an interactive terminal, where a person types the repository name to confirm\. If you are an agent: do not run it/);
  assert.deepEqual(npm.calls(), []);
  assert.ok(!fs.existsSync(path.join(ws, '.aik', 'site')));
});

/** A workspace whose origin is github.com/o/r, with GitHub replaced by a local bare repository. */
function deployFixture({ origin = 'https://github.com/o/r.git', ghPages } = {}) {
  const ws = copyDemo();
  recordTemplate(ws, 'default'); // the template question is asked once, before: not what these tests are about
  g(ws, 'init', '-q');
  if (origin) g(ws, 'remote', 'add', 'origin', origin);
  const bare = path.join(tmp('github-'), 'r.git');
  g(path.dirname(bare), 'init', '-q', '--bare', bare);
  if (ghPages) {
    const seed = tmp('seed-');
    g(seed, 'init', '-q', '-b', DEPLOY_BRANCH);
    for (const [f, t] of Object.entries(ghPages)) write(path.join(seed, f), t);
    g(seed, 'add', '-A');
    g(seed, 'commit', '-q', '-m', 'seed');
    g(seed, 'push', '-q', bare, `${DEPLOY_BRANCH}:${DEPLOY_BRANCH}`);
  }
  return { ws, bare, ...fakeRun({ bare }) };
}
const deploy = (fx, { answer, out = [], ask } = {}) => runPublish(['site', '--deploy', '--workspace', fx.ws, '--out', path.join(fx.ws, '..', 'deploy-out')], { out: (s) => out.push(s), run: fx.run, isTty: () => true, ask: ask ?? (async (q) => { out.push(`ASKED: ${q}`); return answer; }) });
const branchFiles = (bare) => g(bare, 'ls-tree', '-r', '--name-only', DEPLOY_BRANCH).split('\n').sort();

test('--deploy: warns about visibility, needs the repository name typed, builds with the Pages address, pushes gh-pages, names the one setting to switch on, and changes no setting', async () => {
  const fx = deployFixture();
  fx.run('git', ['-C', fx.ws, 'config', 'user.name', 'Ada Example']);
  const out = [];
  // a wrong answer: nothing is built or pushed
  assert.equal(await deploy(fx, { answer: 'yes', out }), 1);
  assert.match(out.join('\n'), /On most GitHub plans a GitHub Pages site is public even when the repository is private\./);
  assert.match(out.join('\n'), /Pages for a private repository needs GitHub Pro, Team or Enterprise at all\./);
  assert.match(out.join('\n'), /Only GitHub Enterprise Cloud can make a Pages site private\./);
  assert.match(out.join('\n'), /will push the built site to the gh-pages branch of o\/r \(a new branch\)\. No repository setting is changed\./);
  assert.match(out.join('\n'), /ASKED: Type the repository name \(o\/r\) to publish, or anything else to stop: /);
  assert.match(out.join('\n'), /Not confirmed: nothing was built for deployment and nothing was pushed\./);
  assert.ok(!fs.existsSync(path.join(fx.ws, '..', 'deploy-out')));
  assert.equal(spawnSync('git', ['-C', fx.bare, 'rev-parse', '--verify', '-q', DEPLOY_BRANCH]).status, 1, 'nothing reached the remote');
  assert.deepEqual(fx.calls.filter((c) => /^npm/.test(c)), []);
  // the right one
  const done = [];
  assert.equal(await deploy(fx, { answer: 'O/R', out: done }), 0, done.join('\n'));
  const site = JSON.parse(readFile(path.join(fx.ws, '..', 'deploy-out', 'aik-site.json')));
  assert.deepEqual([site.url, site.baseUrl], ['https://o.github.io', '/r/'], 'built with the address Pages will use');
  assert.deepEqual(branchFiles(fx.bare), ['.aik-site', 'aik-site.json', 'index.html']);
  assert.match(g(fx.bare, 'show', `${DEPLOY_BRANCH}:.aik-site`), /Published by "aik publish site --deploy"/);
  assert.equal(g(fx.bare, 'log', '-1', '--format=%an', DEPLOY_BRANCH), 'Ada Example', 'the committer is the person\'s own git identity');
  assert.match(done.join('\n'), /Pushed the site to the gh-pages branch of o\/r\. No repository setting was changed\./);
  assert.match(done.join('\n'), /switch this on yourself: o\/r on GitHub > Settings > Pages > Build and deployment > Source: Deploy from a branch > Branch: gh-pages, folder \/ \(root\) > Save\./);
  assert.match(done.join('\n'), /It will then be at https:\/\/o\.github\.io\/r\/ \./);
  // again: a normal push on top, files that left the site are gone, history is kept (never forced)
  const second = deployFixtureBuild(fx, { 'index.html': '<html>v2</html>', 'new.html': 'n' });
  assert.equal(await deploy(second.fx, { answer: 'o/r' }), 0);
  assert.deepEqual(branchFiles(fx.bare), ['.aik-site', 'aik-site.json', 'index.html', 'new.html']);
  assert.equal(g(fx.bare, 'rev-list', '--count', DEPLOY_BRANCH), '2');
  // no credential was written anywhere
  assert.doesNotMatch(readFile(path.join(fx.ws, '.git', 'config')), /token|password|@github/i);
  assert.doesNotMatch(readFile(path.join(fx.ws, 'aik.config.yaml')), /gh-pages|deploy/);
});
function deployFixtureBuild(fx, buildFiles) { return { fx: { ...fx, ...fakeRun({ bare: fx.bare, buildFiles }) } }; }

test('--deploy refuses a gh-pages branch that holds files aik did not publish, an origin that carries a credential, a non-GitHub origin and a missing origin; none of them pushes', async () => {
  const foreign = deployFixture({ ghPages: { 'index.html': 'somebody\'s own site' } });
  const out = [];
  await assert.rejects(() => deploy(foreign, { answer: 'o/r', out }), /the gh-pages branch of o\/r already holds files that aik did not publish \(it has no \.aik-site marker\), so aik will not overwrite them/);
  assert.ok(!out.some((l) => l.startsWith('ASKED')), 'refused before anything was asked');
  assert.deepEqual(branchFiles(foreign.bare), ['index.html'], 'the remote is as it was');
  const ours = deployFixture({ ghPages: { 'index.html': 'old', '.aik-site': 'marker' } });
  assert.equal(await deploy(ours, { answer: 'o/r' }), 0, 'a branch that holds only an earlier aik publish is replaced');
  assert.ok(!branchFiles(ours.bare).includes('stale'));
  await assert.rejects(() => deploy(deployFixture({ origin: 'https://ada:ghp_secret@github.com/o/r.git' }), { answer: 'o/r' }), /the "origin" address carries a user name, password or token; aik will not copy it anywhere/);
  await assert.rejects(() => deploy(deployFixture({ origin: 'https://gitlab.com/o/r.git' }), { answer: 'o/r' }), /is not a github\.com repository; GitHub Pages needs one/);
  await assert.rejects(() => deploy(deployFixture({ origin: null }), { answer: 'o/r' }), /this workspace has no "origin" remote, so there is nowhere to deploy to/);
  assert.equal(DEPLOY_MARKER, '.aik-site');
});

test('a deploy whose build fails pushes nothing', async () => {
  const fx = deployFixture();
  const failing = { ...fx, run: (cmd, args, opts) => (cmd === 'npm' && args[0] === 'run' ? { status: 1, stdout: '', stderr: 'boom' } : fx.run(cmd, args, opts)) };
  await assert.rejects(() => deploy(failing, { answer: 'o/r' }), /the site build failed/);
  assert.equal(spawnSync('git', ['-C', fx.bare, 'rev-parse', '--verify', '-q', DEPLOY_BRANCH]).status, 1);
});

// ---- doctor, the router, the old HTML publisher ---------------------------------------------------------------------------------------

test('aik doctor warns about Node and npm only when a site is configured', () => {
  const ws = copyDemo();
  const npm = npmStub();
  const noNpm = { ...process.env, PATH: path.dirname(process.execPath) === '/usr/bin' ? '/usr/bin' : '/usr/bin:/bin' };
  const base = node([path.join(ws, 'scripts', 'doctor.mjs'), '--workspace', ws], { env: noNpm });
  assert.doesNotMatch(base.stdout, /npm/, 'no site configured: nothing about npm');
  edit(ws, 'aik.config.yaml', /publish: \[\]/.exec(readFile(path.join(ws, 'aik.config.yaml')))[0], 'publish:\n  - target: site\n');
  const without = node([path.join(ws, 'scripts', 'doctor.mjs'), '--workspace', ws], { env: noNpm });
  assert.match(without.stdout, /warn {2}npm not found: aik publish site builds the Docusaurus site with it\. Install Node\.js 20 or newer/);
  assert.equal(without.status === 0 || /FAIL/.test(without.stdout), true);
  const withNpm = node([path.join(ws, 'scripts', 'doctor.mjs'), '--workspace', ws], { env: { ...process.env, ...npm.env } });
  assert.match(withNpm.stdout, /ok {4}npm is installed \(for aik publish site\)/);
  assert.match(withNpm.stdout, /can build the Docusaurus site/);
});

test('/aik publish dispatches to the publish verb (one source of truth), and that skill builds and previews but never deploys', () => {
  const door = readFile(path.join(ROOT, 'global', 'skills', 'aik', 'SKILL.md'));
  assert.match(door, /seven everyday words \(add, learn, ask, prepare, check, handover, share\)/);
  assert.doesNotMatch(door, /First word is `publish`|Never run `--deploy`/, 'the front door no longer carries its own publish logic');
  assert.doesNotMatch(door, /`aik publish site` \(never with `--deploy`\)/);
  const skill = readFile(path.join(ROOT, 'engine', 'skills', 'aik-publish', 'SKILL.md'));
  assert.match(skill, /\*\*Never run `--deploy`\.\*\* It puts the site on the internet, and it needs the person at their own terminal to type the repository name\./);
  assert.match(skill, /ask once in \*\*one Cursor question card\*\*/);
  assert.match(skill, /\*\*The bundled default template\*\* \(Recommended\)/);
  assert.match(skill, /node scripts\/publish\.mjs site --template <default \| owner\/name \| folder>/);
  assert.match(skill, /cd <that folder> && npm run serve/);
  assert.match(skill, /<http:\/\/localhost:3000>/);
  assert.match(skill, /`aik publish site --deploy`, run in this workspace, which asks them to confirm before it publishes anything/);
  assert.match(skill, /Pages for a private repository needs GitHub Pro, Team or Enterprise at all; and that only Enterprise Cloud can make a Pages site private/);
  assert.match(skill, /landing page with offline search/);
  assert.match(skill, /node scripts\/publish\.mjs markdown/);
  assert.match(skill, /node scripts\/publish\.mjs confluence/);
  assert.doesNotMatch(skill, /node scripts\/publish\.mjs site --deploy/, 'it never tells the agent to run the deploy');
  assert.match(aik(['help']).stdout, /sync \[--pull\]  stale  lint.*publish markdown\|site\|confluence/);
  assert.match(aik(['help']).stdout, /sign\|verify <dir>/);
});

test('the docs say what the site needs and how it deploys, and the template config and .gitignore know the new folder', () => {
  const doc = readFile(path.join(ROOT, 'engine', 'publishers', 'docusaurus.md'));
  assert.match(doc, /\*\*npm runs the template's code during the build\*\*, so only use a template you trust\./);
  assert.match(doc, /\*\*It never changes a repository setting\*\*/);
  assert.match(doc, /What a template must have/);
  const pub = readFile(path.join(ROOT, 'docs', 'publishing.md'));
  assert.match(pub, /Pages for a private repository needs GitHub Pro, Team or Enterprise at all, and only Enterprise Cloud can make a Pages site private\./);
  assert.match(pub, /\*\*A template is code that npm runs while the site builds: only use one you trust\.\*\*/);
  assert.match(readFile(path.join(ROOT, 'workspace-template', '.gitignore')), /^\.aik\/site\/$/m);
  assert.doesNotMatch(readFile(path.join(ROOT, 'workspace-template', '.gitignore')), /^_site\/$/m);
  assert.match(readFile(path.join(ROOT, 'workspace-template', 'aik.config.yaml')), /target: site\n#     template: default/);
});
