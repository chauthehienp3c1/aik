// A real `aik publish site`: real npm, real Docusaurus. Slow and needs the network, so it only runs when AIK_REAL_SITE_BUILD=1
// (the offline suite uses an npm stand-in and cannot tell whether Docusaurus keeps the HTML aik writes).
//   AIK_REAL_SITE_BUILD=1 node --test test/site-real-build.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { copyDemo, node, write } from './helpers.mjs';
import { convertPage } from '../engine/scripts/lib/site.mjs';

const enabled = process.env.AIK_REAL_SITE_BUILD === '1';

test('real Docusaurus build: compact header, collapsed review details, Sources rows and anchors, client module bundled, hostile quotes inert', { skip: !enabled && 'set AIK_REAL_SITE_BUILD=1 (needs npm and the network)', timeout: 900000 }, async () => {
  const { parseHTML } = await import('linkedom');
  const ws = copyDemo();
  const r = node([path.join(ws, 'scripts', 'publish.mjs'), '--workspace', ws, 'site', '--template', 'default']);
  assert.equal(r.status, 0, r.stderr + r.stdout.slice(-1500));
  const site = path.join(ws, '.aik', 'site');

  // a page whose quotes try to break out of their row, built through the same conversion the publisher uses
  const hostile = ['</details><img src=x onerror=alert(1)>', '</details></li></ol><script>alert(1)</script>', '[x](javascript:alert(1)) **b** `t` <a href="https://evil.example">c</a>'];
  const body = ['# Hostile', '', ...hostile.map((_, i) => `Claim ${i}.[^${i}]`), '', '## Evidence', '',
    ...hostile.map((q, i) => `[^${i}]: [pebble-api@2d462c2] src/<b>x${i}</b>/a.ts:1-2 "${q.replace(/"/g, '\\"')}"`)].join('\n');
  const p = { rel: 'kb/flows/hostile.md', text: '', data: { evidence: 'verified', summary: 'x', verified_at: { date: '2026-10-20', commit: '2d462c2aa' } }, body, title: 'Hostile' };
  const manifest = { sources: [{ id: 'pebble-api', type: 'repo', location: 'git@github.com:acme/api.git' }] };
  write(path.join(site, 'docs', 'flows', 'hostile.md'), convertPage(p, { byRel: new Map([[p.rel, p]]), unresolved: [], workspace: 'w', commit: 'abc1234', date: '2026-11-19', manifest }).text);
  const rebuild = spawnSync('npm', ['run', 'build'], { cwd: site, encoding: 'utf8' });
  assert.equal(rebuild.status, 0, (rebuild.stderr + rebuild.stdout).slice(-1500));

  const dom = (rel) => parseHTML(fs.readFileSync(path.join(site, 'build', rel), 'utf8')).document;
  const page = dom('flows/place-order.html');
  const article = page.querySelector('article');
  assert.match(article.querySelector('blockquote').textContent.trim(), /^Draft · .*source [0-9a-f]{7}$/, 'one short status line');
  const details = article.querySelector('details.aik-review-details');
  assert.ok(details, 'the review account is a collapsed details element');
  assert.match(details.textContent, /Human review/);
  assert.doesNotMatch(article.textContent, /not found/i);
  const rows = [...article.querySelectorAll('ol > li')].filter((li) => li.querySelector('a[id^="aik-src-"]'));
  assert.ok(rows.length >= 3, 'Sources rows');
  for (const li of rows) assert.ok(page.getElementById(li.querySelector('a[id^="aik-src-"]').id), 'anchor present');
  const marker = article.querySelector('a[href="#aik-src-1"]');
  assert.ok(marker, 'inline marker links to its row');

  const bad = dom('flows/hostile.html').querySelector('article');
  assert.equal(bad.querySelectorAll('img, script').length, 0, 'no element from a quote');
  assert.equal(bad.querySelectorAll('[onerror]').length, 0);
  assert.equal([...bad.querySelectorAll('a')].filter((a) => /^(javascript:|https:\/\/evil)/.test(a.getAttribute('href') ?? '')).length, 0, 'no link from a quote');
  const quotes = [...bad.querySelectorAll('details.aik-source-quote')];
  assert.equal(quotes.length, hostile.length, 'every quote stays in its own details');
  assert.match(quotes[0].textContent, /<\/details><img src=x onerror=alert\(1\)>/, 'the quote is shown as text');

  const js = fs.readdirSync(path.join(site, 'build', 'assets', 'js')).filter((f) => f.endsWith('.js')).map((f) => fs.readFileSync(path.join(site, 'build', 'assets', 'js', f), 'utf8')).join('\n');
  assert.match(js, /aik-source-preview/, 'the client module is in the bundle');
});
