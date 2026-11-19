import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import { copyDemo, node, ROOT, write, readFile, edit } from './helpers.mjs';

const reindex = (ws) => { const r = node([path.join(ws, 'scripts', 'build-index.mjs'), '--workspace', ws]); assert.equal(r.status, 0, r.stderr); };
import { runPublish } from '../engine/scripts/publish.mjs';

const publish = (ws, args, opts = {}) => node([path.join(ws, 'scripts', 'publish.mjs'), '--workspace', ws, ...args], opts);
const setPublish = (ws, yaml) => edit(ws, 'aik.config.yaml', /publish: \[\]/.exec(readFile(path.join(ws, 'aik.config.yaml')))[0], `publish:\n${yaml}`);

test('publish refuses to run unless the knowledge base lints clean, and writes nothing', () => {
  const ws = copyDemo();
  edit(ws, 'kb/glossary.md', '# Glossary', '# Glossary\n\nA token: ghp_abcdefghijklmnopqrstuvwxyz0123456789ABCD\n');
  for (const target of ['site', 'markdown', 'confluence']) {
    const r = publish(ws, [target]);
    assert.equal(r.status, 1, target);
    assert.match(r.stderr, /does not lint clean/, target);
  }
  assert.ok(!fs.existsSync(path.join(ws, '.aik', 'site')), 'no site folder was made');
  assert.ok(!fs.existsSync(path.join(ws, '_markdown')));
  assert.ok(!fs.existsSync(path.join(ws, 'publish', 'confluence-state.json')));
});

test('raw HTML in a page is neutralised in the bundle (the site\'s version is in test/site.test.mjs)', () => {
  const ws = copyDemo();
  // inside a sentence that already has its citation, so the page still lints clean
  edit(ws, 'kb/system/map.md', 'Maps `POST /orders` to `placeOrder` in checkout.', 'Maps `POST /orders` to <script>alert(1)</script> <img src=x onerror=alert(2)> in checkout.');
  const r = publish(ws, ['markdown']);
  assert.equal(r.status, 0, r.stderr + r.stdout);
  const md = readFile(path.join(ws, '_markdown', 'kb', 'system', 'map.md'));
  assert.doesNotMatch(md, /<script|<img/);
  assert.match(md, /&lt;script>alert\(1\)/);
});

test('markdown output folders: must be inside the workspace, not its own content, and never empty a folder it did not create', () => {
  const ws = copyDemo();
  for (const bad of ['kb', 'roles', '.', '../out', 'sources/x', '.aik/out', 'scripts', '/tmp/abs']) {
    const r = publish(ws, ['markdown', '--out', bad]);
    assert.equal(r.status, 1, bad);
    assert.match(r.stderr, /output folder|part of the workspace|escapes the workspace|absolute|Path escapes/i, bad);
  }
  write(path.join(ws, 'mine', 'precious.txt'), 'keep');
  let r = publish(ws, ['markdown', '--out', 'mine']);
  assert.equal(r.status, 1);
  assert.match(r.stderr, /already has files that a publish did not create/);
  assert.equal(readFile(path.join(ws, 'mine', 'precious.txt')), 'keep');
  r = publish(ws, ['markdown', '--out', 'site2']);
  assert.equal(r.status, 0);
  write(path.join(ws, 'site2', 'stale.html'), 'old');
  r = publish(ws, ['markdown', '--out', 'site2']);
  assert.equal(r.status, 0, 'a folder an earlier publish made is reused');
  assert.ok(!fs.existsSync(path.join(ws, 'site2', 'stale.html')), 'and emptied first');
});

test('include / exclude: defaults publish open-questions and doc-vs-code; exclude opts out, and sources/ can never be published', () => {
  const ws = copyDemo();
  let r = publish(ws, ['markdown']);
  assert.equal(r.status, 0, r.stderr);
  assert.ok(fs.existsSync(path.join(ws, '_markdown', 'kb', 'open-questions.md')), 'included by default');
  assert.ok(fs.existsSync(path.join(ws, '_markdown', 'kb', 'doc-vs-code.md')), 'included by default');
  setPublish(ws, '  - target: markdown\n    include: [kb/**]\n    exclude: [kb/open-questions.md, kb/doc-vs-code.md]\n');
  r = publish(ws, ['markdown']);
  assert.equal(r.status, 0, r.stderr);
  assert.ok(!fs.existsSync(path.join(ws, '_markdown', 'kb', 'open-questions.md')), 'excluded when listed');
  assert.ok(!fs.existsSync(path.join(ws, '_markdown', 'roles')), 'roles were not included this time');
  const ws4 = copyDemo();
  r = publish(ws4, ['markdown']);
  assert.equal(r.status, 0, r.stderr);
  assert.ok(!fs.existsSync(path.join(ws4, '_markdown', 'roles')), 'roles/ is not published by default');
  setPublish(ws4, '  - target: markdown\n    include: [kb/**, roles/**]\n');
  r = publish(ws4, ['markdown']);
  assert.equal(r.status, 0, r.stderr);
  assert.ok(fs.existsSync(path.join(ws4, '_markdown', 'roles', 'developer.md')), 'roles/ publishes when a team lists it');
  const ws2 = copyDemo();
  setPublish(ws2, '  - target: markdown\n    include: [sources/**]\n');
  r = publish(ws2, ['markdown']);
  assert.equal(r.status, 1);
  assert.match(r.stderr, /not publishable.*sources\/ and \.aik\/ never are/);
  const ws3 = copyDemo();
  setPublish(ws3, '  - target: markdown\n    include: [kb/**, "../outside/**"]\n');
  assert.match(publish(ws3, ['markdown']).stderr, /not a valid pattern/);
});

test('markdown bundle: the pages with their banners, a README that says it is a copy, no placeholders', () => {
  const ws = copyDemo();
  const r = publish(ws, ['markdown']);
  assert.equal(r.status, 0, r.stderr);
  const out = path.join(ws, '_markdown');
  assert.match(readFile(path.join(out, 'README.md')), /read-only copy\. Do not edit/);
  assert.match(readFile(path.join(out, 'kb', 'flows', 'place-order.md')), /^> Draft · not agent-checked · source 75319f4$/m);
  assert.ok(!fs.existsSync(path.join(out, 'kb', 'system', 'integrations.md')));
  assert.ok(fs.existsSync(path.join(out, '.aik-publish')));
});

// ---- Confluence, against a stand-in server ----

function standIn({ user = 'me@example.com', token = 'tok-SECRET-123' } = {}) {
  const pages = new Map();
  const log = [];
  let next = 5000;
  const mode = { status: null };
  const server = http.createServer((req, res) => {
    let body = '';
    req.on('data', (c) => { body += c; });
    req.on('end', () => {
      const send = (code, obj) => { res.writeHead(code, { 'content-type': 'application/json' }); res.end(JSON.stringify(obj)); };
      log.push({ method: req.method, url: req.url, auth: req.headers.authorization, body: body ? JSON.parse(body) : null });
      if (mode.status) return send(mode.status, { message: 'forced' });
      if (req.headers.authorization !== `Basic ${Buffer.from(`${user}:${token}`).toString('base64')}`) return send(401, { message: `bad credentials ${token}` });
      const m = /^\/wiki\/rest\/api\/content(?:\/(\d+))?/.exec(req.url);
      if (!m) return send(404, { message: 'no such route' });
      if (req.method === 'POST' && !m[1]) {
        const b = JSON.parse(body);
        if ([...pages.values()].some((p) => p.title === b.title)) return send(400, { message: `A page with this title already exists: ${b.title}` });
        const id = String(next++);
        pages.set(id, { id, title: b.title, space: b.space.key, ancestors: b.ancestors ?? [], body: b.body.storage.value, version: 1 });
        return send(200, { id, title: b.title, version: { number: 1 } });
      }
      const page = pages.get(m[1]);
      if (!page) return send(404, { message: 'not found' });
      if (req.method === 'GET') return send(200, { id: page.id, version: { number: page.version } });
      if (req.method === 'PUT') {
        const b = JSON.parse(body);
        if (b.version.number !== page.version + 1) return send(409, { message: 'version conflict' });
        Object.assign(page, { title: b.title, body: b.body.storage.value, version: b.version.number });
        return send(200, { id: page.id, version: { number: page.version } });
      }
      return send(405, {});
    });
  });
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve({ server, pages, log, mode, user, token, base: `http://127.0.0.1:${server.address().port}/wiki` })));
}

async function confluence(ws, args, env) {
  const lines = [];
  const saved = { e: process.env.CONFLUENCE_EMAIL, t: process.env.CONFLUENCE_API_TOKEN };
  if (env) { process.env.CONFLUENCE_EMAIL = env.user; process.env.CONFLUENCE_API_TOKEN = env.token; } else { delete process.env.CONFLUENCE_EMAIL; delete process.env.CONFLUENCE_API_TOKEN; }
  try {
    const code = await runPublish(['confluence', '--workspace', ws, ...args], { out: (s) => lines.push(s) });
    return { code, text: lines.join('\n') };
  } catch (e) {
    return { code: 1, text: `${lines.join('\n')}\nerror: ${e.message}` };
  } finally {
    if (saved.e === undefined) delete process.env.CONFLUENCE_EMAIL; else process.env.CONFLUENCE_EMAIL = saved.e;
    if (saved.t === undefined) delete process.env.CONFLUENCE_API_TOKEN; else process.env.CONFLUENCE_API_TOKEN = saved.t;
  }
}

test('confluence: a dry run is the default, needs no credentials, and sends nothing', async () => {
  const s = await standIn();
  try {
    const ws = copyDemo();
    setPublish(ws, `  - target: confluence\n    base_url: ${s.base}\n    space: PAY\n`);
    const r = await confluence(ws, []);
    assert.equal(r.code, 0, r.text);
    assert.match(r.text, /Confluence plan for .*space PAY: \d+ to create, 0 to update, 0 unchanged/);
    assert.match(r.text, /Dry run: nothing was sent/);
    assert.match(r.text, /Diagrams are written as code blocks holding the Mermaid source/);
    assert.equal(s.log.length, 0);
    assert.ok(!fs.existsSync(path.join(ws, 'publish', 'confluence-state.json')));
  } finally { s.server.close(); }
});

test('confluence: --apply creates pages, records only ids, marks pages as generated, links by title; a second run changes nothing', async () => {
  const s = await standIn();
  try {
    const ws = copyDemo();
    setPublish(ws, `  - target: confluence\n    base_url: ${s.base}\n    space: PAY\n    parent: 123\n    title_prefix: "KB - "\n`);
    const r = await confluence(ws, ['--apply'], s);
    assert.equal(r.code, 0, r.text);
    assert.match(r.text, /Done: \d+ created, 0 updated, 0 unchanged, 0 skipped, 0 failed/);
    const state = JSON.parse(readFile(path.join(ws, 'publish', 'confluence-state.json')));
    assert.equal(state.space, 'PAY');
    assert.ok(Object.keys(state.pages).length >= 9);
    for (const v of Object.values(state.pages)) assert.deepEqual(Object.keys(v).sort(), ['hash', 'id', 'title', 'version']);
    const created = [...s.pages.values()];
    assert.ok(created.every((p) => p.title.startsWith('KB - ')));
    const root = created.find((p) => p.title === 'KB - Pebble Pizza knowledge base');
    assert.ok(root, 'the index becomes the parent page');
    assert.deepEqual(root.ancestors, [{ id: '123' }]);
    const order = created.find((p) => p.title === 'KB - Placing an order');
    assert.deepEqual(order.ancestors, [{ id: root.id }]);
    const flows = created.find((p) => p.title === 'KB - Flows');
    assert.match(flows.body, /<ac:link><ri:page ri:content-title="KB - Order lifecycle" \/>/);
    assert.match(order.body, /Generated from the demo-workspace workspace \(<code>kb\/flows\/place-order\.md<\/code>\)\. Do not edit this page here/);
    assert.match(order.body, /Draft · not agent-checked · source 75319f4/);
    assert.match(order.body, /Diagram \(Mermaid source/);
    assert.ok(created.some((p) => /open questions/i.test(p.title)), 'open-questions publishes by default unless exclude lists it');
    // the secret never lands in anything the workspace keeps
    const everything = JSON.stringify(state) + r.text + readFile(path.join(ws, 'aik.config.yaml'));
    assert.ok(!everything.includes(s.token));
    assert.ok(!everything.includes(Buffer.from(`${s.user}:${s.token}`).toString('base64')));
    // second run: nothing to do, no writes
    const writes = s.log.filter((l) => l.method !== 'GET').length;
    const again = await confluence(ws, ['--apply'], s);
    assert.equal(again.code, 0, again.text);
    assert.match(again.text, /0 created, 0 updated, \d+ unchanged/);
    assert.equal(s.log.filter((l) => l.method !== 'GET').length, writes);
  } finally { s.server.close(); }
});

test('confluence: only changed pages are updated, using the current version; an edit made in Confluence is not overwritten without --overwrite', async () => {
  const s = await standIn();
  try {
    const ws = copyDemo();
    setPublish(ws, `  - target: confluence\n    base_url: ${s.base}\n    space: PAY\n`);
    assert.equal((await confluence(ws, ['--apply'], s)).code, 0);
    // change one page in the workspace (inside a cited sentence, so lint stays clean)
    edit(ws, 'kb/system/map.md', 'Maps `POST /orders`', 'Routes `POST /orders`');
    s.log.length = 0;
    let r = await confluence(ws, [], s);
    assert.match(r.text, /0 to create, 1 to update/);
    r = await confluence(ws, ['--apply'], s);
    assert.equal(r.code, 0, r.text);
    const writes = s.log.filter((l) => l.method === 'PUT');
    assert.equal(writes.length, 1);
    assert.equal(writes[0].body.version.number, 2);
    // someone edits the page in Confluence; the next publish must not trample it
    const gloss = [...s.pages.values()].find((p) => /System map/.test(p.title));
    gloss.version += 1;
    gloss.body = '<p>edited by a person</p>';
    edit(ws, 'kb/system/map.md', 'Routes `POST /orders`', 'Directs `POST /orders`');
    r = await confluence(ws, ['--apply'], s);
    assert.equal(r.code, 2, r.text);
    assert.match(r.text, /skipped kb\/system\/map\.md: edited in Confluence since the last publish/);
    assert.equal(gloss.body, '<p>edited by a person</p>');
    r = await confluence(ws, ['--apply', '--overwrite'], s);
    assert.equal(r.code, 0, r.text);
    assert.notEqual(gloss.body, '<p>edited by a person</p>');
  } finally { s.server.close(); }
});

test('confluence: pages it did not create are never touched; a title clash is reported, not adopted', async () => {
  const s = await standIn();
  try {
    s.pages.set('42', { id: '42', title: 'Glossary', space: 'PAY', ancestors: [], body: '<p>someone else\'s page</p>', version: 7 });
    const ws = copyDemo();
    setPublish(ws, `  - target: confluence\n    base_url: ${s.base}\n    space: PAY\n`);
    const r = await confluence(ws, ['--apply'], s);
    assert.equal(r.code, 2, r.text);
    assert.match(r.text, /failed {2}kb\/glossary\.md: .*title already exists.*set title_prefix/);
    assert.equal(s.pages.get('42').body, '<p>someone else\'s page</p>');
    assert.equal(s.pages.get('42').version, 7);
    assert.ok(!s.log.some((l) => l.method === 'PUT' && l.url.includes('/42')));
    const state = JSON.parse(readFile(path.join(ws, 'publish', 'confluence-state.json')));
    assert.ok(!('kb/glossary.md' in state.pages));
  } finally { s.server.close(); }
});

test('confluence: bad credentials stop the run at once and the token is not echoed', async () => {
  const s = await standIn();
  try {
    const ws = copyDemo();
    setPublish(ws, `  - target: confluence\n    base_url: ${s.base}\n    space: PAY\n`);
    const r = await confluence(ws, ['--apply'], { user: s.user, token: 'wrong-token-VALUE' });
    assert.equal(r.code, 1, r.text);
    assert.match(r.text, /Stopped early: Confluence refused the credentials or the permission \(HTTP 401\)/);
    assert.equal(s.log.length, 1, 'no further requests after a 401');
    assert.ok(!r.text.includes('wrong-token-VALUE') && !r.text.includes(s.token));
  } finally { s.server.close(); }
});

test('confluence: rate limiting stops the run; missing credentials and a plain-http base_url are refused', async () => {
  const s = await standIn();
  try {
    const ws = copyDemo();
    setPublish(ws, `  - target: confluence\n    base_url: ${s.base}\n    space: PAY\n`);
    s.mode.status = 429;
    const r = await confluence(ws, ['--apply'], s);
    assert.match(r.text, /Stopped early: Confluence is rate limiting/);
    assert.equal(s.log.length, 1);
    const none = await confluence(ws, ['--apply']);
    assert.match(none.text, /Set CONFLUENCE_EMAIL and CONFLUENCE_API_TOKEN/);
    const ws2 = copyDemo();
    setPublish(ws2, '  - target: confluence\n    base_url: http://wiki.example.com/wiki\n    space: PAY\n');
    assert.match((await confluence(ws2, [])).text, /must start with https:\/\//);
    const ws3 = copyDemo();
    setPublish(ws3, '  - target: confluence\n    base_url: https://user:pw@wiki.example.com/wiki\n    space: PAY\n');
    assert.match((await confluence(ws3, [])).text, /must not contain a user name or password/);
  } finally { s.server.close(); }
});

test('confluence: pages dropped from the publish set are reported and left in place', async () => {
  const s = await standIn();
  try {
    const ws = copyDemo();
    setPublish(ws, `  - target: confluence\n    base_url: ${s.base}\n    space: PAY\n`);
    assert.equal((await confluence(ws, ['--apply'], s)).code, 0);
    const before = s.pages.size;
    edit(ws, 'aik.config.yaml', '\n    space: PAY\n', '\n    space: PAY\n    exclude: [kb/glossary.md, kb/open-questions.md, kb/doc-vs-code.md]\n');
    const r = await confluence(ws, ['--apply'], s);
    assert.match(r.text, /no longer published: "Glossary".*delete it there if you want it gone/);
    assert.equal(s.pages.size, before, 'nothing was deleted');
  } finally { s.server.close(); }
});

test('confluence: the recorded space must match the settings', async () => {
  const s = await standIn();
  try {
    const ws = copyDemo();
    setPublish(ws, `  - target: confluence\n    base_url: ${s.base}\n    space: PAY\n`);
    assert.equal((await confluence(ws, ['--apply'], s)).code, 0);
    edit(ws, 'aik.config.yaml', '\n    space: PAY', '\n    space: OTHER');
    const r = await confluence(ws, [], s);
    assert.match(r.text, /records pages in .* space PAY, but the settings now say .* space OTHER/);
  } finally { s.server.close(); }
});

test('the old plain-HTML pages publisher and its example workflow are gone, with no compatibility layer', () => {
  for (const f of ['engine/publishers/pages', 'engine/publishers/pages.md', 'engine/publishers/pages-workflow.yml', 'examples/check-site.mjs']) assert.ok(!fs.existsSync(path.join(ROOT, f)), f);
  const ws = copyDemo();
  for (const target of ['pages', 'template']) {
    const r = publish(ws, [target, 'acme']);
    assert.equal(r.status, 1, target);
    assert.match(r.stderr, /Unknown target .*Use markdown, site or confluence/, target);
  }
  setPublish(ws, '  - target: pages\n');
  assert.notEqual(publish(ws, ['markdown']).status, 0, 'target: pages in aik.config.yaml is no longer valid');
});
