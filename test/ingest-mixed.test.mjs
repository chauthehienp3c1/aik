// `aik ingest <item...>`: folders, files, web pages and repositories in one command; the default workspace; the url adapter's new rules.
// No test reaches the internet: web pages come from a server on 127.0.0.1 (the test-only hook of the url adapter lets plain http through
// for loopback addresses; the command line has no such switch), and every other address is refused before anything is fetched.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import http from 'node:http';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { Readable } from 'node:stream';
import { zipSync, strToU8 } from 'fflate';
import { tmp, write, aik, initWorkspaceCopy } from './helpers.mjs';
import { ingestMixed, classify } from '../src/ingest-mixed.mjs';
import { loadManifest } from '../engine/scripts/lib/workspace.mjs';
import { ingest as urlIngest } from '../engine/scripts/adapters/url.mjs';
import { makeDocx, makeXlsx, makePdf, makeNestedBomb, HTML_PAGE } from './convert-fixtures.mjs';

// every workspace imported in this process adds its own exit handlers (the write lock); a test file opens many workspaces
process.setMaxListeners(100);

const PERSON_PAGE = `<!doctype html><html><head><title>Team contacts</title></head><body><article><h1>Team contacts</h1>
<p>The on-call lead for the payments team answers questions about settlement, refunds and the nightly batch, every working day.</p>
<p>Write to avery.chen@acme-corp.io or call +44 20 7946 0958 during office hours; outside them use the pager rota.</p>
<p>The rota is kept in the team handbook and changes at the start of every quarter, so check it before you page anyone.</p></article></body></html>`;
const SECRET_PAGE = '<html><body><h1>Deploy notes</h1><p>Use token ghp_abcdefghijklmnopqrstuvwxyz0123456789ABCD for the mirror, then remove it again.</p></body></html>';

/** A server on 127.0.0.1 with a few pages; `hits` counts what was asked for. */
async function server() {
  const hits = [];
  const srv = http.createServer((req, res) => {
    hits.push(req.url);
    const send = (type, body, status = 200, extra = {}) => { res.writeHead(status, { 'content-type': type, ...extra }); res.end(body); };
    if (req.url === '/runbook') return send('text/html; charset=utf-8', HTML_PAGE, 200, { etag: '"v1"' });
    if (req.url === '/people') return send('text/html', PERSON_PAGE);
    if (req.url === '/secret') return send('text/html', SECRET_PAGE);
    if (req.url === '/zip') return send('application/zip', 'PK');
    if (req.url === '/hop') return send('text/plain', '', 302, { location: 'http://example.org/elsewhere' });
    if (req.url === '/secret.pdf') return send('application/pdf', makePdf(['Deploy token ghp_abcdefghijklmnopqrstuvwxyz0123456789ABCD for the mirror.']));
    if (req.url === '/notes.pdf') return send('application/pdf', makePdf(['Served PDF text about the settlement window.']));
    return send('text/plain', 'not here', 404);
  });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${srv.address().port}`;
  return { base, hits, close: () => new Promise((r) => srv.close(r)) };
}

function newWorkspace(folder) {
  const dir = path.join(tmp(), folder);
  const r = initWorkspaceCopy('mix-ws', dir, ['--no-git']);
  assert.equal(r.status, 0, r.stderr + r.stdout);
  return dir;
}

function gitClone() {
  const dir = path.join(tmp('clone-'), 'billing-api');
  fs.mkdirSync(dir, { recursive: true });
  const git = (...a) => spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.invalid', ...a], { cwd: dir, encoding: 'utf8' });
  git('init', '-q', '-b', 'main');
  write(path.join(dir, 'README.md'), '# billing-api\n\nHandles invoices.\n');
  write(path.join(dir, 'src', 'invoice.js'), 'export const total = (lines) => lines.reduce((s, l) => s + l.amount, 0);\n');
  git('add', '-A');
  git('commit', '-q', '-m', 'first');
  return dir;
}

const run = async (ws, items, extra = {}) => {
  const lines = [];
  const r = await ingestMixed({ ws, items, noIndex: true, say: (l) => lines.push(l), warn: () => {}, ...extra });
  return { ...r, text: lines.join('\n') };
};

const statusOf = (r, needle) => r.results.flatMap((x) => x.entries).find((e) => String(e.display).includes(needle))?.status;

test('classification: folder, file, web page, repository URL, clone path; refusals are named', () => {
  const d = tmp();
  fs.mkdirSync(path.join(d, 'docs'));
  fs.mkdirSync(path.join(d, 'clone', '.git'), { recursive: true });
  write(path.join(d, 'a.docx'), 'x');
  const kind = (s) => classify(s, { cwd: d }).kind;
  assert.equal(kind('docs'), 'folder');
  assert.equal(kind('a.docx'), 'file');
  assert.equal(kind('clone'), 'repo-path');
  assert.equal(kind('https://example.com/guide'), 'web');
  assert.equal(kind('https://github.com/org/name'), 'repo-url');
  assert.equal(kind('https://github.com/org/name.git'), 'repo-url');
  assert.equal(kind('https://gitlab.com/org/name/'), 'repo-url');
  assert.equal(kind('https://github.com/org/name/blob/main/README.md'), 'web');
  assert.equal(kind('https://example.com/team/tools.git'), 'repo-url');
  assert.equal(kind('git@github.com:org/name.git'), 'repo-url');
  assert.equal(kind('ssh://git@host/org/name.git'), 'repo-url');
  assert.equal(kind('missing.docx'), 'missing');
  const http = classify('http://example.com/a', { cwd: d });
  assert.equal(http.kind, 'refused');
  assert.match(http.why, /only https/);
  const cred = classify('https://user:hunter2@example.com/a', { cwd: d });
  assert.equal(cred.kind, 'refused');
  assert.match(cred.why, /user name or password/);
  assert.ok(!cred.item.includes('hunter2'), 'the password is never shown');
});

test('one command, mixed items: a folder, a file, a local web page and a clone path; each gets a line and a failure stops nothing', async (t) => {
  const srv = await server();
  t.after(srv.close);
  const ws = newWorkspace('mix-ws');
  const stuff = tmp('stuff-');
  write(path.join(stuff, 'docs', 'notes.md'), '# Notes\n\nThe nightly batch starts at 02:00.\n');
  write(path.join(stuff, 'docs', 'sub', 'b.md'), '# B\n\nSecond note about retries.\n');
  fs.writeFileSync(path.join(stuff, 'docs', 'overview.docx'), makeDocx());
  fs.writeFileSync(path.join(stuff, 'docs', 'plan.xlsx'), await makeXlsx());
  write(path.join(stuff, 'docs', 'pic.png'), 'png');
  fs.writeFileSync(path.join(stuff, 'handbook.pdf'), makePdf(['Handbook: always page the on-call lead first.']));
  const clone = gitClone();
  const items = [path.join(stuff, 'docs'), path.join(stuff, 'handbook.pdf'), `${srv.base}/runbook`, clone, path.join(stuff, 'nope.docx')];
  const r = await run(ws, items, { fetchOptions: { allowLoopbackHttp: true } });

  assert.equal(r.failed, 1, r.text);
  assert.equal(statusOf(r, 'nope.docx'), 'failed');
  assert.equal(statusOf(r, 'overview.docx'), 'added');
  assert.equal(statusOf(r, 'plan.xlsx'), 'added');
  assert.equal(statusOf(r, 'pic.png'), 'not-read');
  assert.equal(statusOf(r, 'handbook.pdf'), 'added');
  assert.equal(statusOf(r, '/runbook'), 'added');
  assert.equal(statusOf(r, clone), 'added');
  assert.match(r.text, /1 picture not read/, 'gaps are printed');
  assert.match(r.text, /not read\s+pic\.png/, 'what is not read is printed with its name');

  const sources = loadManifest(ws).sources;
  const byId = Object.fromEntries(sources.map((s) => [s.id, s]));
  for (const id of ['notes', 'b', 'overview', 'plan', 'handbook', 'billing-api']) assert.ok(byId[id], `${id} registered: ${Object.keys(byId)}`);
  assert.equal(byId['billing-api'].type, 'repo');
  const webId = sources.find((s) => /runbook/.test(s.id))?.id;
  assert.ok(webId, 'the web page is a source');
  const overview = fs.readFileSync(path.join(ws, byId.overview.normalized), 'utf8');
  assert.match(overview, /\| Daily cap \| 5000 \|/);
  const plan = fs.readFileSync(path.join(ws, byId.plan.normalized), 'utf8');
  assert.match(plan, /## Sheet: Budget/);
  assert.match(plan, /## Sheet: People/);
  assert.match(plan, /## Sheet: Empty/);
  const page = fs.readFileSync(path.join(ws, sources.find((s) => s.id === webId).normalized), 'utf8');
  assert.match(page, /Restart the queue worker only after draining it/);
  assert.match(page, /\[the drain guide\]\(http:\/\/127\.0\.0\.1:\d+\/docs\/drain\)/, 'links are made absolute');
  assert.doesNotMatch(page, /Copyright footer links/, 'the page footer was cut with the navigation');

  // run it again: nothing changes, nothing is added twice
  const again = await run(ws, items, { fetchOptions: { allowLoopbackHttp: true } });
  assert.equal(again.counts.added + again.counts.updated, 0, again.text);
  assert.equal(again.counts.unchanged, 7);
  assert.equal(loadManifest(ws).sources.length, sources.length);
  assert.equal(srv.hits.filter((h) => h === '/runbook').length, 2);
});

test('the same file named twice (alone and inside its folder) is one source, and same-named files in different folders are two', async () => {
  const ws = newWorkspace('dup-ws');
  const d = tmp('dup-');
  write(path.join(d, 'one', 'readme.md'), '# One\n\nFirst readme body text.\n');
  write(path.join(d, 'two', 'readme.md'), '# Two\n\nSecond readme body text, different.\n');
  const r = await run(ws, [path.join(d, 'one'), path.join(d, 'two'), path.join(d, 'one', 'readme.md')]);
  assert.equal(r.failed, 0, r.text);
  const sources = loadManifest(ws).sources;
  assert.equal(sources.length, 2, sources.map((s) => s.id).join(','));
  assert.equal(r.results[2].entries[0].status, 'unchanged', 'the third item is the first one again');
  const bodies = sources.map((s) => fs.readFileSync(path.join(ws, s.normalized), 'utf8'));
  assert.ok(bodies.some((b) => /First readme body/.test(b)) && bodies.some((b) => /Second readme body/.test(b)), 'neither overwrote the other');
});

test('a web page with personal data is brought in and the personal data is reported (values not shown)', async (t) => {
  const srv = await server();
  t.after(srv.close);
  const ws = newWorkspace('pii-ws');
  const r = await run(ws, [`${srv.base}/people`], { fetchOptions: { allowLoopbackHttp: true } });
  assert.equal(r.failed, 0, r.text);
  assert.equal(statusOf(r, '/people'), 'added');
  assert.match(r.text, /personal data found in this page: 1 line with an e-mail address, 1 line with a phone number/);
  assert.doesNotMatch(r.text, /acme-corp|7946/, 'the values are not printed');
  const src = loadManifest(ws).sources[0];
  const body = fs.readFileSync(path.join(ws, src.normalized), 'utf8');
  assert.match(body, /avery\.chen@acme-corp\.io/, 'the page text was brought in whole, for a person to decide');
  assert.match(body, /Team contacts/);
});

test('a page that contains a secret, a non-https link, a credentialed link, a private address and a link that redirects to http are all refused', async (t) => {
  const srv = await server();
  t.after(srv.close);
  const ws = newWorkspace('refuse-ws');
  const r = await run(ws, [`${srv.base}/secret`, 'http://example.com/page', 'https://user:hunter2@example.com/page', 'https://192.168.1.20/admin', 'https://localhost/x', `${srv.base}/hop`, `${srv.base}/zip`, `${srv.base}/missing`], { fetchOptions: { allowLoopbackHttp: true } });
  assert.equal(r.failed, 8, r.text);
  assert.equal(loadManifest(ws).sources.length, 0, 'nothing was written');
  const why = (needle) => r.results.flatMap((x) => x.entries).find((e) => String(e.display).includes(needle))?.why;
  assert.match(why('/secret'), /contains a secret/);
  assert.match(why('http://example.com'), /only https/);
  assert.match(r.results[2].entries[0].why, /user name or password/);
  assert.match(why('192.168.1.20'), /private network/);
  assert.match(why('localhost'), /private network/);
  assert.match(why('/hop'), /only https/);
  assert.match(why('/zip'), /application\/zip/);
  assert.match(why('/missing'), /HTTP 404/);
  assert.ok(!r.text.includes('hunter2'), 'a password in an address is never printed');
  assert.equal(srv.hits.filter((h) => h === '/hop').length, 1, 'the redirecting address was asked once and its target was never fetched');
  assert.doesNotMatch(srv.hits.join(','), /elsewhere/);
});

test('a PDF behind a link is read as a PDF', async (t) => {
  const srv = await server();
  t.after(srv.close);
  const ws = newWorkspace('webpdf-ws');
  const r = await run(ws, [`${srv.base}/notes.pdf`], { fetchOptions: { allowLoopbackHttp: true } });
  assert.equal(r.failed, 0, r.text);
  const body = fs.readFileSync(path.join(ws, loadManifest(ws).sources[0].normalized), 'utf8');
  assert.match(body, /Served PDF text about the settlement window\./);
});

test('without the test-only hook the command line cannot fetch plain http, even from this machine', async (t) => {
  const srv = await server();
  t.after(srv.close);
  const ws = newWorkspace('nohook-ws');
  const r = await run(ws, [`${srv.base}/runbook`]);
  assert.equal(r.failed, 1);
  assert.match(r.text, /only https/);
  assert.equal(srv.hits.length, 0, 'the server was never asked');
});

test('url adapter (the workspace script): personal data is reported not refused; a secret still refuses; credentials and http are refused', async () => {
  const stub = (body) => async () => ({ status: 200, headers: { get: (h) => (h.toLowerCase() === 'content-type' ? 'text/html' : null) }, body: Readable.from([Buffer.from(body)]) });
  const r = await urlIngest({ input: 'https://docs.example.org/contacts', transport: stub(PERSON_PAGE) });
  assert.match(r.markdown, /avery\.chen@acme-corp\.io/);
  assert.ok(r.notes.some((n) => /personal data found in the fetched page: 1 line with an e-mail address, 1 line with a phone number/.test(n)), r.notes.join('|'));
  assert.ok(!r.notes.join('|').includes('acme-corp'), 'values are not in the report');
  await assert.rejects(() => urlIngest({ input: 'https://docs.example.org/deploy', transport: stub(SECRET_PAGE) }), /contains a secret/);
  await assert.rejects(() => urlIngest({ input: 'http://docs.example.org/x' }), /https/);
  await assert.rejects(() => urlIngest({ input: 'https://u:p@docs.example.org/x' }), /credentialed/);
  await assert.rejects(() => urlIngest({ input: 'https://10.0.0.5/x' }), /private network/);
});

test('the real transport connects through the guarded lookup: a name (not an address) that resolves to this machine is reachable only through the test hook', async (t) => {
  const srv = await server();
  t.after(srv.close);
  const port = srv.base.split(':').pop();
  const ws = newWorkspace('named-ws');
  const refused = await run(ws, [`https://localhost:${port}/runbook`]);
  assert.equal(refused.failed, 1);
  assert.match(refused.text, /private network/);
  const ok = await run(ws, [`http://localhost:${port}/runbook`], { fetchOptions: { allowLoopbackHttp: true } });
  assert.equal(ok.failed, 0, ok.text);
  assert.equal(srv.hits.filter((h) => h === '/runbook').length, 1);
});

test('command line: no workspace anywhere creates the default one, once, says where, and the second run uses it', () => {
  const home = tmp('aikhome-');
  const kb = path.join(tmp('kb-parent-'), 'my-knowledge');
  const cwd = tmp('cwd-');
  write(path.join(cwd, 'notes.md'), '# Notes\n\nThe nightly batch starts at 02:00.\n');
  const env = { AIK_HOME: home, AIK_KNOWLEDGE_DIR: kb };
  const first = aik(['ingest', 'notes.md', '--no-index'], { cwd, env });
  assert.equal(first.status, 0, first.stdout + first.stderr);
  assert.equal((first.stdout.match(/Created your knowledge folder at /g) ?? []).length, 1);
  assert.ok(first.stdout.includes(kb), 'it says where');
  assert.ok(fs.existsSync(path.join(kb, 'aik.config.yaml')));
  const record = () => JSON.parse(fs.readFileSync(path.join(home, 'workspaces.json'), 'utf8')).workspaces;
  assert.equal(record().length, 1);
  assert.equal(record()[0].path, fs.realpathSync(kb));
  assert.match(first.stdout, /added\s+notes\.md\s+->\s+notes/);

  const second = aik(['ingest', 'notes.md', '--no-index'], { cwd, env });
  assert.equal(second.status, 0, second.stdout + second.stderr);
  assert.doesNotMatch(second.stdout, /Created your knowledge folder/);
  assert.match(second.stdout, /unchanged\s+notes\.md/);
  assert.equal(record().length, 1, 'still one workspace');
  assert.equal(loadManifest(kb).sources.length, 1);
  assert.deepEqual(fs.readdirSync(cwd), ['notes.md'], 'nothing was written next to the file or in the folder it was run from');
});

test('command line: exit status is 1 when an item failed, 0 otherwise; older forms still work', () => {
  const home = tmp('aikhome-');
  const ws = path.join(tmp(), 'cli-ws');
  const env = { AIK_HOME: home };
  assert.equal(aik(['init', 'cli-ws', ws, '--no-git'], { env }).status, 0);
  const d = tmp('items-');
  write(path.join(d, 'ok.md'), '# Ok\n\nThis note is fine.\n');
  const bad = aik(['ingest', path.join(d, 'ok.md'), 'http://example.com/x', path.join(d, 'gone.pdf'), '--no-index'], { cwd: ws, env });
  assert.equal(bad.status, 1, bad.stdout + bad.stderr);
  assert.match(bad.stdout, /added\s+.*ok\.md/);
  assert.match(bad.stdout, /FAILED\s+http:\/\/example\.com\/x\s+only https/);
  assert.match(bad.stdout, /FAILED\s+.*gone\.pdf/);
  assert.match(bad.stdout, /1 added, 0 updated, 0 unchanged; 2 failed\./);

  const fine = aik(['ingest', path.join(d, 'ok.md'), '--no-index'], { cwd: ws, env });
  assert.equal(fine.status, 0);
  assert.match(fine.stdout, /unchanged/);

  // `ingest folder` is the workspace's own script and is untouched
  write(path.join(d, 'folder', 'f.md'), '# F\n\nA note inside a folder.\n');
  const old = aik(['ingest', 'folder', path.join(d, 'folder'), '--no-index'], { cwd: ws, env });
  assert.equal(old.status, 0, old.stderr);
  assert.match(old.stdout, /1 added, 0 updated, 0 unchanged, 0 skipped\./);
  assert.match(aik(['ingest', '--help'], { cwd: ws, env }).stdout, /aik ingest folder \[dir\]/);
  assert.match(aik(['ingest', 'x.md', '--help'], { cwd: ws, env }).stdout, /Usage: aik ingest <item>/);
  assert.equal(aik(['ingest', path.join(d, 'ok.md'), '--trust', 'nonsense'], { cwd: ws, env }).status, 1);
});

test('a workspace on an older engine is told to update, and nothing is changed', async () => {
  const ws = newWorkspace('old-ws');
  fs.rmSync(path.join(ws, 'scripts', 'lib', 'folder-ingest.mjs'));
  const d = tmp();
  write(path.join(d, 'a.md'), '# A\n\nBody.\n');
  await assert.rejects(() => run(ws, [path.join(d, 'a.md')]), /older engine.*aik update/);
  assert.ok(!fs.existsSync(path.join(ws, '.aik', 'added')), 'nothing was staged');
});

const filesUnder = (dir) => (fs.existsSync(dir) ? fs.readdirSync(dir, { recursive: true }).filter((f) => fs.statSync(path.join(dir, f)).isFile()) : []);

test('no password is ever printed, whatever the scheme of the address that carried it', async () => {
  const ws = newWorkspace('creds-ws');
  const items = ['http://user:S3cretPw@example.com/x', 'ftp://user:S3cretPw@example.com/x', 'https://user:S3cretPw@example.com/page', 'ssh://user:S3cretPw@git.example.com/org/name.git', 'https://user:S3cretPw@git.example.com/org/name.git', 'sftp://u:S3cretPw@host/f'];
  const r = await run(ws, items);
  assert.equal(r.failed, 6, r.text);
  assert.ok(!r.text.includes('S3cretPw'), r.text);
  assert.ok(!JSON.stringify(r.results).includes('S3cretPw'));
  const cli = aik(['ingest', ...items, '--no-index'], { cwd: path.dirname(ws), env: { AIK_HOME: tmp('aikhome-') }, });
  assert.ok(!(cli.stdout + cli.stderr).includes('S3cretPw'));
});

test('text that looks like a credential is refused before anything is written: a PDF, a note, a text file and a PDF behind a link', async (t) => {
  const srv = await server();
  t.after(srv.close);
  const ws = newWorkspace('secret-ws');
  const d = tmp('secret-');
  const token = 'ghp_abcdefghijklmnopqrstuvwxyz0123456789ABCD';
  fs.writeFileSync(path.join(d, 'deploy.pdf'), makePdf([`Deploy token ${token} for the mirror.`]));
  write(path.join(d, 'note.md'), `# Note\n\nUse ${token} here.\n`);
  write(path.join(d, 'plain.txt'), `Use ${token} here too, then rotate it.\n`);
  const r = await run(ws, [path.join(d, 'deploy.pdf'), path.join(d, 'note.md'), path.join(d, 'plain.txt'), `${srv.base}/secret.pdf`], { fetchOptions: { allowLoopbackHttp: true } });
  assert.equal(r.failed, 4, r.text);
  assert.equal((r.text.match(/Nothing was written/g) ?? []).length, 4, 'each message says nothing was written, and that is true:');
  assert.ok(!r.text.includes(token), 'the value is never printed');
  assert.deepEqual(filesUnder(path.join(ws, '.aik', 'added')), [], 'no staged copy');
  assert.ok(!fs.existsSync(path.join(ws, '.aik', 'added-origins.json')));
  assert.equal(loadManifest(ws).sources.length, 0);
  assert.deepEqual(filesUnder(path.join(ws, 'sources', 'normalized')).filter((f) => !f.endsWith('.gitkeep')), []);
  assert.deepEqual(filesUnder(path.join(ws, 'sources', 'exports')).filter((f) => !f.endsWith('.gitkeep')), []);
});

test('staging is kept out of git and out of `aik ingest folder`; deleting it and running again changes nothing, even with same-named files', async () => {
  const ws = newWorkspace('stage-ws');
  spawnSync('git', ['init', '-q', '-b', 'main'], { cwd: ws });
  const d = tmp('stage-');
  write(path.join(d, 'one', 'readme.md'), '# One\n\nFirst readme body text.\n');
  write(path.join(d, 'two', 'readme.md'), '# Two\n\nSecond readme body text, different.\n');
  fs.writeFileSync(path.join(d, 'two', 'plan.xlsx'), await makeXlsx());
  const items = [path.join(d, 'one'), path.join(d, 'two')];
  const first = await run(ws, items);
  assert.equal(first.failed, 0, first.text);
  const ids = loadManifest(ws).sources.map((s) => s.id).sort();
  assert.equal(ids.length, 3);
  assert.ok(filesUnder(path.join(ws, '.aik', 'added')).length >= 3, 'staged under .aik/added');
  assert.deepEqual(filesUnder(path.join(ws, 'sources', 'exports')).filter((f) => !f.endsWith('.gitkeep')), [], 'nothing in the folder `ingest folder` reads');
  const ignored = spawnSync('git', ['check-ignore', '-q', '.aik/added/x/y.md'], { cwd: ws });
  assert.equal(ignored.status, 0, 'git ignores the staged copies');
  assert.equal(spawnSync('git', ['check-ignore', '-q', '.aik/added-origins.json'], { cwd: ws }).status, 0);

  fs.rmSync(path.join(ws, '.aik', 'added'), { recursive: true });
  const again = await run(ws, items);
  assert.equal(again.failed, 0, again.text);
  assert.equal(again.counts.unchanged, 3, again.text);
  assert.equal(again.counts.added + again.counts.updated, 0, again.text);
  assert.deepEqual(loadManifest(ws).sources.map((s) => s.id).sort(), ids, 'no duplicate source');
});

test('a batch over the cap is refused before anything is written, and an archive limit names every file it leaves out', async () => {
  const ws = newWorkspace('cap-ws');
  const many = {};
  for (let i = 0; i < 12; i++) many[`notes/n${i}.md`] = strToU8(`# Note ${i}\n\nBody ${i}.\n`);
  const d = tmp('cap-');
  fs.writeFileSync(path.join(d, 'many.zip'), zipSync(many));
  const r = await run(ws, [path.join(d, 'many.zip')], { limits: { maxFiles: 5 } });
  assert.equal(r.failed, 12, r.text);
  assert.match(r.text, /12 files is more than the 5 one batch takes; nothing was written/);
  assert.deepEqual(filesUnder(path.join(ws, '.aik', 'added')), []);
  assert.ok(!fs.existsSync(path.join(ws, '.aik', 'added')) || fs.readdirSync(path.join(ws, '.aik', 'added')).length === 0, 'no item folder left behind');
  assert.equal(loadManifest(ws).sources.length, 0);

  fs.writeFileSync(path.join(d, 'bomb.zip'), makeNestedBomb({ levels: 3, per: 20, size: 100_000 }));
  const bomb = await run(ws, [path.join(d, 'bomb.zip')], { limits: { archive: { maxEntries: 8, maxBytes: 5_000_000 } } });
  assert.match(bomb.text, /limit of 8 files was reached/);
  assert.ok(filesUnder(path.join(ws, '.aik', 'added')).length <= 8, 'what was read is within the budget');
  const refusedAll = await run(ws, [path.join(d, 'bomb.zip')], { limits: { maxFiles: 2, archive: { maxEntries: 8, maxBytes: 5_000_000 } } });
  assert.equal(refusedAll.failed >= 1, true);
  assert.match(refusedAll.text, /nothing was written/);
});

test('a repository address on a private network is refused like a web page, and says how to ingest a private git server on purpose', async () => {
  const ws = newWorkspace('repo-ws');
  const resolve = async (h) => (h === 'git.example.org' ? [{ address: '10.1.2.3', family: 4 }] : [{ address: '93.184.216.34', family: 4 }]);
  const r = await run(ws, ['https://10.0.0.5/team/tools.git', 'https://git.corp.internal/team/tools.git', 'https://git.example.org/team/tools.git', 'git@192.168.1.9:team/tools.git', 'ssh://git@127.0.0.1/team/tools.git'], { fetchOptions: { resolve } });
  assert.equal(r.failed, 5, r.text);
  for (const e of r.results.flatMap((x) => x.entries)) {
    assert.match(e.why, /private network/, e.display);
    assert.match(e.why, /aik ingest repo <url>/);
  }
  assert.equal(loadManifest(ws).sources.length, 0);
  assert.ok(!fs.existsSync(path.join(os.homedir(), '.aik', 'repos', 'repo-ws')), 'nothing was cloned under <aik home>/repos/<workspace>');
});

test('the converted-text cap: files after it are named as left out, with what to do, not dropped quietly', async () => {
  const ws = newWorkspace('bytes-ws');
  const d = tmp('bytes-');
  for (let i = 0; i < 8; i++) write(path.join(d, `f${i}.md`), `# F${i}\n\n${'text '.repeat(400)}\n`);
  const r = await run(ws, [d], { limits: { maxItemBytes: 5000 } });
  assert.equal(r.failed, 0, r.text);
  assert.match(r.text, /left out: this command holds at most \d+ MB of converted text per item/);
  const left = r.results[0].entries.find((e) => e.status === 'not-read');
  assert.match(left.display, /^\d+ more files/);
  assert.equal(loadManifest(ws).sources.length + Number(left.display.match(/^(\d+)/)[1]), 8, 'every file is either in or named as left out');
});

test('names that share a long prefix still get distinct ids: the hash is never what the 56-character cut removes', async () => {
  const ws = newWorkspace('long-ws');
  const d = tmp('long-');
  const prefix = 'quarterly-business-review-board-pack-for-the-payments-platform-';
  assert.ok(prefix.length > 60);
  write(path.join(d, `${prefix}alpha.md`), '# Alpha\n\nFirst long-named note, its own body text.\n');
  write(path.join(d, `${prefix}beta.md`), '# Beta\n\nSecond long-named note, a different body.\n');
  write(path.join(d, `${prefix}gamma.md`), '# Gamma\n\nThird long-named note, yet another body.\n');
  const first = await run(ws, [d]);
  assert.equal(first.failed, 0, first.text);
  const ids = loadManifest(ws).sources.map((s) => s.id);
  assert.equal(ids.length, 3, ids.join(','));
  assert.equal(new Set(ids).size, 3);
  assert.ok(ids.every((id) => id.length <= 56));
  const bodies = loadManifest(ws).sources.map((s) => fs.readFileSync(path.join(ws, s.normalized), 'utf8')).join('\n');
  for (const w of ['First long-named', 'Second long-named', 'Third long-named']) assert.match(bodies, new RegExp(w));
  const second = await run(ws, [d]);
  assert.equal(second.counts.updated + second.counts.added, 0, second.text);
  assert.equal(second.counts.unchanged, 3);
});

test('a lost or missing identity file is not a change: the same ingest again leaves the manifest byte for byte as it was, collisions included', async () => {
  const ws = newWorkspace('lost-ws');
  const d = tmp('lost-');
  write(path.join(d, 'one', 'readme.md'), '# One\n\nFirst readme body text.\n');
  write(path.join(d, 'two', 'readme.md'), '# Two\n\nSecond readme body text, different.\n');
  fs.writeFileSync(path.join(d, 'two', 'plan.xlsx'), await makeXlsx());
  const items = [path.join(d, 'one'), path.join(d, 'two')];
  assert.equal((await run(ws, items)).failed, 0);
  const manifest = () => fs.readFileSync(path.join(ws, 'sources', 'manifest.yaml'));
  const before = manifest();
  assert.equal(loadManifest(ws).sources.length, 3);
  // what a fresh clone has: the committed manifest and normalized files, and neither the staging folder nor the identity file
  fs.rmSync(path.join(ws, '.aik', 'added'), { recursive: true });
  fs.rmSync(path.join(ws, '.aik', 'added-origins.json'));
  const again = await run(ws, items);
  assert.equal(again.failed, 0, again.text);
  assert.equal(again.counts.unchanged, 3, again.text);
  assert.equal(again.counts.updated + again.counts.added, 0, again.text);
  assert.ok(manifest().equals(before), 'the manifest is identical: no new location, revision, alias or supersedes');
  assert.ok(fs.existsSync(path.join(ws, '.aik', 'added-origins.json')), 'the identity file is written again');
});

test('the converted-text cap holds for a single file too, and a folder checks the next file before reading it', async () => {
  const ws = newWorkspace('onecap-ws');
  const d = tmp('onecap-');
  write(path.join(d, 'big.md'), `# Big\n\n${'word '.repeat(2000)}\n`);
  const single = await run(ws, [path.join(d, 'big.md')], { limits: { maxItemBytes: 5000 } });
  assert.equal(single.failed, 1, single.text);
  assert.match(single.text, /holds at most \d+ MB of converted text per item/);
  assert.equal(loadManifest(ws).sources.length, 0);
  assert.ok(!fs.existsSync(path.join(ws, '.aik', 'added')), 'nothing was staged');
  // a zip whose contents together are over the cap is refused as a whole
  const zipped = path.join(d, 'pack.zip');
  fs.writeFileSync(zipped, zipSync({ 'a.md': strToU8(`# A\n\n${'word '.repeat(600)}\n`), 'b.md': strToU8(`# B\n\n${'word '.repeat(600)}\n`) }));
  const z = await run(ws, [zipped], { limits: { maxItemBytes: 4000 } });
  assert.match(z.text, /over the item's remaining room|does not fit|per item/);
  assert.ok(!fs.existsSync(path.join(ws, '.aik', 'added')) || filesUnder(path.join(ws, '.aik', 'added')).length <= 1);
  // folder: the second file would not fit, so it is never read
  const folder = path.join(d, 'folder');
  write(path.join(folder, 'a.md'), `# A\n\n${'word '.repeat(500)}\n`);
  write(path.join(folder, 'b.md'), `# B\n\n${'word '.repeat(500)}\n`);
  const f = await run(ws, [folder], { limits: { maxItemBytes: 3000 } });
  assert.match(f.text, /1 more file \(b\.md\).*does not fit/s);
  assert.equal(loadManifest(ws).sources.length, 1);
});

test('a malformed ssh address is refused, and repository failures never show a password', async () => {
  const ws = newWorkspace('ssh-ws');
  const r = await run(ws, ['ssh://[bad', 'https://user:S3cretPw@git.example.com/org/name.git']);
  assert.equal(r.failed, 2, r.text);
  assert.match(r.results[0].entries[0].why, /not a valid ssh address/);
  assert.ok(!r.text.includes('S3cretPw'));
});
