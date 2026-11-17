import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { protectUrls, findDoubleQuotedSpans } from '../engine/scripts/lib/site.mjs';

const L13 = '[^13]: [config-repo-gateway-yml] L596-596 "      verify-url: ${AUTH_VERIFY_URL:http://auth:8088/api/auth/verify}"';
const L2 = '[^3]: [api-gateway@01117ba] src/main/resources/application.yml:5-5 "    import: \\"optional:configserver:${CONFIG_SERVER_URL:http://localhost:8888}\\""';
const PROSE = 'Default is http://example.com/docs for local testing.';

test('findDoubleQuotedSpans respects escaped inner quotes', () => {
  const spans = findDoubleQuotedSpans(L2);
  assert.equal(spans.length, 1);
  assert.equal(L2.slice(spans[0][0], spans[0][1]), L2.match(/"[^]*"$/)[0]);
});

test('protectUrls three reference line shapes', () => {
  const r13 = protectUrls(L13);
  assert.match(r13.text, /http\\:\/\/auth:8088\/api\/auth\/verify/);
  assert.ok(r13.escaped >= 1);
  const r2 = protectUrls(L2);
  assert.match(r2.text, /http\\:\/\/localhost:8888/);
  assert.doesNotMatch(r2.text, /http:\/\/localhost:8888[^\\]/);
  assert.match(r2.text, /\\"optional:configserver/);
  const r3 = protectUrls(PROSE);
  assert.equal(r3.text, PROSE);
});

test('protectUrls: two placeholder URLs in one quote, brace then backslash-quote, URL at end of quote', () => {
  const two = '[^1]: src "uris ${A:http://a:1/x} and ${B:http://b:2/y} end"';
  const { text, escaped } = protectUrls(two);
  assert.ok(escaped >= 2);
  assert.match(text, /http\\:\/\/a:1\/x\}/);
  assert.match(text, /http\\:\/\/b:2\/y\}/);
  const brace = 'x "tail ${U:http://host:9/x}\\""';
  const b = protectUrls(brace);
  assert.match(b.text, /http\\:\/\/host:9\/x/);
  const end = '[^1]: x "value ${X:http://end:1/path}"';
  const e = protectUrls(end);
  assert.match(e.text, /http\\:\/\/end:1\/path/);
});

test('protectUrls matches 908121b on pebble open-questions [^13]', () => {
  const kb = fs.readFileSync('/tmp/aik-pebble-upg-p7yi/ws/kb/open-questions.md', 'utf8');
  const src = kb.split('\n').find((l) => l.startsWith('[^13]:'));
  assert.ok(src);
  const { text, escaped } = protectUrls(src);
  assert.match(text, /http\\:\/\/auth:8088\/api\/auth\/verify/);
  assert.ok(escaped >= 1);
});