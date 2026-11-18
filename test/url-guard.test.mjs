// The url adapter's address rules: a page is fetched only from an address that is globally routable, the connection is made to the address
// that was checked (so a name that answers differently later cannot reach a private one), every redirect hop starts again, and one
// deadline covers the whole fetch. No test uses the network or real DNS: a stub resolver answers, and a stub transport "connects" by
// asking the guarded lookup for the address, exactly as a socket does.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Readable } from 'node:stream';
import http from 'node:http';
import { isPublicAddress, isPrivateName, resolvePublic, guardedLookup, fetchPage, describePersonalData } from '../engine/scripts/adapters/url.mjs';

const PUBLIC = '93.184.216.34';

/** What a socket does at connect time: ask the lookup for the address of the host and connect to what it returns. */
const connect = (lookup, host) => new Promise((resolve, reject) => lookup(host, {}, (err, address) => (err ? reject(err) : resolve(address))));

/** A transport that records the address it was handed by the guarded lookup, then answers from `routes` ({ url: { status, location?, body? } }). */
function transport(routes) {
  const log = [];
  const fn = async ({ url, lookup }) => {
    const u = new URL(url);
    const address = /^[\d.]+$|^\[/.test(u.hostname) ? u.hostname : await connect(lookup, u.hostname);
    log.push({ url, address });
    const r = routes[url] ?? { status: 404 };
    return { status: r.status ?? 200, headers: { get: (h) => ({ location: r.location, 'content-type': 'text/html' })[h.toLowerCase()] ?? null }, body: Readable.from([Buffer.from(r.body ?? '')]) };
  };
  fn.log = log;
  return fn;
}

test('which addresses are public: loopback, private, link-local, metadata, CGNAT, reserved and special IPv6 are not', () => {
  const no = ['0.0.0.0', '10.1.2.3', '100.64.0.1', '100.127.255.255', '127.0.0.1', '127.255.255.254', '169.254.169.254', '172.16.0.1', '172.31.255.255', '192.0.0.8', '192.0.2.1', '192.168.1.1',
    '198.18.0.1', '198.51.100.7', '203.0.113.9', '224.0.0.1', '239.255.255.250', '240.0.0.1', '255.255.255.255',
    '::', '::1', '::ffff:127.0.0.1', '::ffff:10.0.0.1', '::ffff:7f00:1', '64:ff9b::7f00:1', '64:ff9b::a00:1', '64:ff9b:1::1', 'fc00::1', 'fd12:3456::1', 'fe80::1', 'fec0::1', 'ff02::1',
    '2001:db8::1', '2001::1', '2002:7f00:1::1', '2002:0a00:0001::1', '100::1', '3fff::1', 'not an address'];
  for (const a of no) assert.equal(isPublicAddress(a), false, a);
  const yes = [PUBLIC, '8.8.8.8', '1.1.1.1', '172.15.255.255', '172.32.0.1', '100.63.255.255', '100.128.0.1', '169.253.0.1', '198.17.255.255', '198.20.0.1', '2606:4700:4700::1111', '2a00:1450:4001::200e', '::ffff:8.8.8.8', '64:ff9b::808:808', '2002:0808:0808::1'];
  for (const a of yes) assert.equal(isPublicAddress(a), true, a);
});

test('names that are local by their shape are refused before anything is resolved', () => {
  for (const h of ['localhost', 'app.localhost', 'printer.local', 'db.internal', 'intranet', 'host.localdomain', '127.0.0.1', '[::1]', '10.0.0.5']) assert.equal(isPrivateName(h), true, h);
  for (const h of ['example.com', 'docs.example.org', PUBLIC]) assert.equal(isPrivateName(h), false, h);
});

test('a hostname that resolves to 127.0.0.1, 10.x, 169.254.169.254 or ::1 is refused; one private answer among public ones refuses the name', async () => {
  for (const address of ['127.0.0.1', '10.0.0.7', '169.254.169.254', '::1', 'fd00::1']) {
    const t = transport({ 'https://docs.example.org/a': { body: 'x' } });
    await assert.rejects(() => fetchPage('https://docs.example.org/a', { transport: t, resolve: async () => [{ address, family: address.includes(':') ? 6 : 4 }] }), /resolves to .*private network/, address);
    assert.deepEqual(t.log, [], 'nothing was connected to');
  }
  const mixed = transport({ 'https://docs.example.org/a': { body: 'x' } });
  await assert.rejects(() => fetchPage('https://docs.example.org/a', { transport: mixed, resolve: async () => [{ address: PUBLIC, family: 4 }, { address: '10.0.0.7', family: 4 }] }), /private network/);
});

test('a public address is accepted, and the connection is made to exactly the address that was checked', async () => {
  const t = transport({ 'https://docs.example.org/a': { body: '<p>hello</p>' } });
  const page = await fetchPage('https://docs.example.org/a', { transport: t, resolve: async () => [{ address: PUBLIC, family: 4 }] });
  assert.equal(page.buffer.toString(), '<p>hello</p>');
  assert.deepEqual(t.log, [{ url: 'https://docs.example.org/a', address: PUBLIC }]);
});

test('the lookup hands back the validated address in both shapes node asks for, and re-resolves at every connection', async () => {
  let calls = 0;
  const lookup = guardedLookup({ resolve: async () => { calls++; return [{ address: PUBLIC, family: 4 }, { address: '2606:4700:4700::1111', family: 6 }]; } });
  const one = await new Promise((res, rej) => lookup('docs.example.org', {}, (e, a, f) => (e ? rej(e) : res({ a, f }))));
  assert.deepEqual(one, { a: PUBLIC, f: 4 });
  const all = await new Promise((res, rej) => lookup('docs.example.org', { all: true }, (e, list) => (e ? rej(e) : res(list))));
  assert.equal(all.length, 2);
  const six = await new Promise((res, rej) => lookup('docs.example.org', { family: 6 }, (e, a, f) => (e ? rej(e) : res({ a, f }))));
  assert.equal(six.f, 6);
  assert.equal(calls, 3, 'nothing is cached between connections');
});

test('DNS rebinding: a name that answers with a public address, then a private one, is refused at the second connection', async () => {
  let n = 0;
  const resolve = async () => { n++; return [{ address: n === 1 ? PUBLIC : '10.0.0.9', family: 4 }]; };
  const t = transport({ 'https://rebind.example.org/start': { status: 302, location: 'https://rebind.example.org/again' }, 'https://rebind.example.org/again': { body: 'secret internal page' } });
  await assert.rejects(() => fetchPage('https://rebind.example.org/start', { transport: t, resolve }), /resolves to 10\.0\.0\.9.*private network/);
  assert.equal(n, 2, 'the name was resolved again for the second hop');
  assert.deepEqual(t.log.map((l) => l.address), [PUBLIC], 'only the public answer was ever connected to');
});

test('a redirect to a private https literal, the metadata address, a local name or http is refused, and its target is never asked', async () => {
  for (const target of ['https://10.0.0.5/admin', 'https://169.254.169.254/latest/meta-data/', 'https://[::1]/x', 'https://[fd00::5]/x', 'https://localhost/x', 'https://db.internal/x', 'http://example.org/plain', 'https://user:pw@example.org/x']) {
    const t = transport({ 'https://docs.example.org/hop': { status: 302, location: target } });
    await assert.rejects(() => fetchPage('https://docs.example.org/hop', { transport: t, resolve: async () => [{ address: PUBLIC, family: 4 }] }), /private network|only https|credentialed/, target);
    assert.equal(t.log.length, 1, `${target}: only the first address was connected to`);
  }
});

test('redirects are followed (up to five) through public addresses, then stop', async () => {
  const routes = {};
  for (let i = 0; i < 7; i++) routes[`https://docs.example.org/${i}`] = { status: 302, location: `https://docs.example.org/${i + 1}` };
  routes['https://docs.example.org/3'] = { body: 'done' };
  const ok = await fetchPage('https://docs.example.org/0', { transport: transport(routes), resolve: async () => [{ address: PUBLIC, family: 4 }] });
  assert.equal(ok.finalUrl, 'https://docs.example.org/3');
  routes['https://docs.example.org/3'] = { status: 302, location: 'https://docs.example.org/4' };
  await assert.rejects(() => fetchPage('https://docs.example.org/0', { transport: transport(routes), resolve: async () => [{ address: PUBLIC, family: 4 }] }), /more than 5 redirects/);
});

test('one deadline covers the whole fetch, and the body is capped', async () => {
  const hang = ({ signal }) => new Promise((_, reject) => signal.addEventListener('abort', () => reject(new Error('aborted'))));
  const started = Date.now();
  await assert.rejects(() => fetchPage('https://docs.example.org/slow', { transport: hang, resolve: async () => [{ address: PUBLIC, family: 4 }], timeoutMs: 80 }), /did not finish answering within \d+ seconds/);
  assert.ok(Date.now() - started < 2000);
  const big = transport({ 'https://docs.example.org/big': { body: 'x'.repeat(5000) } });
  await assert.rejects(() => fetchPage('https://docs.example.org/big', { transport: big, resolve: async () => [{ address: PUBLIC, family: 4 }], maxBytes: 1000 }), /larger than/);
});

test('the test-only loopback hook lets this machine through over http, and nothing else; a name that resolves to a private address is still refused', async () => {
  const lo = [{ address: '127.0.0.1', family: 4 }];
  await assert.rejects(() => fetchPage('http://localhost:8080/x', { transport: transport({}), resolve: async () => lo }), /only https/);
  const t = transport({ 'http://localhost:8080/x': { body: 'ok' } });
  const page = await fetchPage('http://localhost:8080/x', { transport: t, resolve: async () => lo, allowLoopbackHttp: true });
  assert.equal(page.buffer.toString(), 'ok');
  await assert.rejects(() => fetchPage('http://10.0.0.5/x', { transport: transport({}), allowLoopbackHttp: true }), /only https/);
  await assert.rejects(() => fetchPage('https://10.0.0.5/x', { transport: transport({}), allowLoopbackHttp: true }), /private network/);
  await assert.rejects(() => resolvePublic('evil.example.org', { resolve: async () => [{ address: '10.0.0.5', family: 4 }], allowLoopbackHttp: true }), /private network/);
});

test('the personal-data sentence names a kind it does not know as the scanner names it', () => {
  const s = describePersonalData([{ kind: 'email address', lines: [3] }, { kind: 'national id', lines: [9, 12] }]);
  assert.match(s, /1 line with an e-mail address, 2 lines with personal data \(national id\)/);
});

test('the real transport asks the guarded lookup at connect time: a name that resolves to 127.0.0.1 is refused, and the injected resolver is what answered', async () => {
  // no transport is injected: this is node:https with the `lookup` option, so removing that option from the request fails this test
  let asked = 0;
  const resolve = async (host) => { asked++; assert.equal(host, 'docs.example.org'); return [{ address: '127.0.0.1', family: 4 }]; };
  await assert.rejects(() => fetchPage('https://docs.example.org/page', { resolve, timeoutMs: 5000 }), /docs\.example\.org resolves to 127\.0\.0\.1.*private network/);
  assert.equal(asked, 1);
  // and the allowed path through the same real transport really connects to the address the lookup returned
  const srv = http.createServer((req, res) => { res.writeHead(200, { 'content-type': 'text/plain' }); res.end('through the guarded lookup'); });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  try {
    let named = 0;
    const page = await fetchPage(`http://localhost:${srv.address().port}/x`, { resolve: async () => { named++; return [{ address: '127.0.0.1', family: 4 }]; }, allowLoopbackHttp: true, timeoutMs: 5000 });
    assert.equal(page.buffer.toString(), 'through the guarded lookup');
    assert.ok(named >= 1, 'the connection asked the injected resolver');
  } finally { await new Promise((r) => srv.close(r)); }
});
