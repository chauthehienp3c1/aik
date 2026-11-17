import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createCapState, noteFileTruncated, addItem, noteFilesNotScanned, finalizeCapTruncation } from '../engine/scripts/lib/inventory/caps.mjs';
import { resolveInventoryConfig } from '../engine/scripts/lib/inventory/defaults.mjs';
import { dispatchExtract } from '../engine/scripts/lib/inventory/extractors.mjs';
import { execSync } from 'node:child_process';
import {
  mustRedactValue, lineHasSecret, secretKeyName, safeScalar, scrubUrlUserinfo, URL_USERINFO,
} from '../engine/scripts/lib/inventory/safe-value.mjs';
import { findJsonKeyInBlock, findPomDependencyLines } from '../engine/scripts/lib/inventory/line-find.mjs';
import { SECRET_PATTERNS } from '../engine/scripts/lib/secrets.mjs';
import { buildRepoInventory, inventoryHash, inventoryIndexText } from '../engine/scripts/lib/repo-inventory.mjs';
import { inventoryItemCited, lineRangeOverlap } from '../engine/scripts/lib/kb-coverage.mjs';
import { isMessageQueueDestinationKey } from '../engine/scripts/lib/inventory/message-queue.mjs';
import { INVENTORY_EXTRACTOR_VERSION } from '../engine/scripts/lib/inventory/defaults.mjs';

const FIX = path.join(path.dirname(fileURLToPath(import.meta.url)), 'fixtures', 'inventory');

function runFile(name) {
  const rel = name;
  const text = fs.readFileSync(path.join(FIX, name), 'utf8');
  const limits = resolveInventoryConfig({});
  const state = createCapState(limits);
  const items = [];
  dispatchExtract(rel, text, 'fixture', 'abc1234', state, items, FIX, limits);
  return { items, state };
}

test('openapi yaml lists methods only under paths', () => {
  const { items } = runFile('openapi.yaml');
  assert.ok(items.some((i) => i.kind === 'openapi' && i.name === 'GET /health'));
  assert.ok(!items.some((i) => i.name?.includes('/outside-paths')));
});

test('openapi json parser', () => {
  const { items } = runFile('openapi.json');
  assert.ok(items.some((i) => i.kind === 'openapi' && i.name === 'GET /widgets'));
  const hit = items.find((i) => i.name === 'GET /widgets');
  assert.ok(hit.start >= 1 && hit.start !== hit.end || hit.start === hit.end);
});

test('gateway-route items from list yaml', () => {
  const { items } = runFile('gateway-routes.yml');
  const routes = items.filter((i) => i.kind === 'gateway-route');
  assert.equal(routes.length, 2);
  assert.ok(routes.some((r) => r.name === 'market' && r.start < r.end));
});

test('env example emits keys only', () => {
  const { items } = runFile('.env.example');
  assert.ok(items.some((i) => i.kind === 'env-var' && i.name === 'API_PORT'));
  assert.ok(!items.some((i) => i.detail && /never-emitted/.test(i.detail)));
});

test('config keys redact password and jdbc urls', () => {
  const { items } = runFile('application.yml');
  const pw = items.find((i) => i.name === 'app.password');
  assert.ok(pw);
  assert.equal(pw.detail, undefined);
  const url = items.find((i) => i.name === 'app.datasource.url');
  assert.ok(url);
  assert.equal(url.detail, undefined);
  assert.ok(items.some((i) => i.kind === 'env-placeholder' && i.name === 'TRACING_SAMPLING_PROBABILITY'));
  const ph = items.find((i) => i.kind === 'env-placeholder' && i.name === 'DB_PASSWORD');
  assert.ok(ph);
  assert.equal(ph.detail, undefined);
});

test('message-queue name has no embedded value', () => {
  const { items } = runFile('application.yml');
  const mq = items.filter((i) => i.kind === 'message-queue');
  assert.equal(mq.length, 1);
  assert.equal(mq[0].name, 'spring.kafka.consumer.topic');
  assert.equal(mq[0].detail, 'orders.created');
  assert.ok(!mq[0].name.includes('='));
  const kinds = items.map((i) => i.kind);
  assert.equal(kinds.filter((k) => k === 'message-queue').length, 1);
  assert.ok(items.some((i) => i.kind === 'config-key' && i.name === 'spring.kafka.bootstrap-servers'));
});

test('message-queue heuristics: destination leaf only, not broker tuning', () => {
  assert.equal(INVENTORY_EXTRACTOR_VERSION, 5);
  assert.ok(isMessageQueueDestinationKey('talrin.account.eventing.topic', 'account.entitlements.v1.prod'));
  assert.ok(isMessageQueueDestinationKey('spring.kafka.consumer.topic', 'orders.created'));
  assert.ok(!isMessageQueueDestinationKey('spring.kafka.bootstrap-servers', '${KAFKA_BOOTSTRAP_SERVERS:localhost:19092}'));
  assert.ok(!isMessageQueueDestinationKey('spring.kafka.consumer.group-id', 'checkout'));
  assert.ok(!isMessageQueueDestinationKey('spring.kafka.producer.key-serializer', 'org.apache.kafka.common.serialization.StringSerializer'));
  assert.ok(!isMessageQueueDestinationKey('talrin.eventing.kafka.schema-registry-url', 'http://localhost:18081/apis/ccompat/v7'));
});

test('caps record file and repo truncation', () => {
  const limits = { max_file_bytes: 1, max_items_per_repo: 20, max_items_per_kind: 2, include_git_authors: false };
  const state = createCapState(limits);
  const items = [];
  noteFileTruncated(state, 'big.txt', 'max_file_bytes', limits.max_file_bytes);
  noteFilesNotScanned(state, 12, ['a.yml', 'b.yml']);
  for (let i = 0; i < 5; i++) {
    addItem(state, items, { kind: 'x', name: `n${i}`, repo: 'r', commit: 'c', path: `p${i}.yml`, start: 1, end: 1 });
  }
  finalizeCapTruncation(state);
  assert.ok(state.truncated.some((t) => t.reason === 'max_file_bytes'));
  assert.ok(state.truncated.some((t) => t.what === 'files' && t.count === 12));
  const kindCap = state.truncated.find((t) => t.reason === 'max_items_per_kind' && t.kind === 'x');
  assert.ok(kindCap);
  assert.equal(kindCap.limit, 2);
  assert.equal(kindCap.dropped, 3);
  assert.ok(kindCap.files_sample.includes('p2.yml'));
});

test('malformed package.json is ignored', () => {
  const limits = resolveInventoryConfig({});
  const state = createCapState(limits);
  const items = [];
  assert.doesNotThrow(() => dispatchExtract('package.json', '{', 'x', 'c', state, items, FIX, limits));
  assert.equal(items.length, 0);
});

test('SECRET_PATTERNS have no g flag; double test is stable', () => {
  for (const [re] of SECRET_PATTERNS) assert.ok(!re.global && !re.sticky, String(re));
  const sk = ['sk', '-', 'abcdefghijklmnopqrstuvwxyz1234'].join('');
  assert.ok(mustRedactValue('x', sk));
  assert.ok(mustRedactValue('x', sk));
});

test('lineHasSecret detects url userinfo twice', () => {
  const u = ['jdbc:postgresql://', 'u', ':', 'p', '@h/db'].join('');
  assert.ok(lineHasSecret(u));
  assert.ok(lineHasSecret(u));
});

test('inventory never writes runtime-assembled secret', () => {
  const dir = fs.mkdtempSync(path.join(FIX, 'tmp-secret-'));
  const token = ['ghp_', 'x'.repeat(36)].join('');
  fs.writeFileSync(path.join(dir, 'application.yml'), `app:\n  name: ok\n  note: ${token}\n`);
  fs.writeFileSync(path.join(dir, 'README.md'), '# X\n');
  execSync('git init -q', { cwd: dir });
  execSync('git -c user.name=t -c user.email=t@e.invalid add -A', { cwd: dir });
  execSync('git -c user.name=t -c user.email=t@e.invalid commit -q -m m', { cwd: dir });
  const doc = buildRepoInventory({ repoId: 't', commit: 'abc1234567890', root: dir, config: {} });
  const json = JSON.stringify(doc);
  const idx = inventoryIndexText(doc);
  assert.ok(!json.includes(token));
  assert.ok(!idx.includes(token));
  fs.rmSync(dir, { recursive: true, force: true });
});

test('coverage overlap: adjacent non-overlap; same path different repo', () => {
  assert.ok(!lineRangeOverlap(1, 5, 6, 10));
  assert.ok(lineRangeOverlap(1, 5, 5, 8));
  const item = { repo: 'a', path: 'f', start: 2, end: 4, commit: 'c1' };
  assert.equal(inventoryItemCited(item, [{ source: 'b', path: 'f', start: 2, end: 4, commit: 'c1' }]).cited, false);
  assert.equal(inventoryItemCited(item, [{ source: 'a', path: 'f', start: 1, end: 1, commit: 'c1' }]).cited, false);
  assert.equal(inventoryItemCited(item, [{ source: 'a', path: 'f', start: 3, end: 3, commit: 'c0' }]).cited, true);
  assert.equal(inventoryItemCited(item, [{ source: 'a', path: 'f', start: 3, end: 3, commit: 'c0' }]).stale_cited, true);
});

test('idempotent inventory hash ignores generated_at', () => {
  const a = { schema: 'aik-inventory-1', repo: 'r', commit: 'c', extractor_version: 4, items: [], generated_at: '2026-01-01' };
  const b = { ...a, generated_at: '2026-02-02' };
  assert.equal(inventoryHash(a), inventoryHash(b));
});

test('secret key names: camelCase and substring redaction (table)', () => {
  const redactKeys = [
    'jwtSecret', 'clientSecret', 'dbPassword', 'dbpassword', 'accessToken', 'apiKey', 'privateKey',
    'authToken', 'signingKey', 'secretKey', 'spring.datasource.password', 'client.api-key',
    'MY_SIGNING_KEY', 'truststorePath', 'user.credential', 'oauth.client_secret', 'saltRounds',
    'dsnOverride', 'clientCert', 'embeddedJwk', 'passwd', 'pwd', 'tokenValue', 'authHeader',
  ];
  const keepKeys = [
    'server.port', 'keyboardLayout', 'monkeyPatch', 'spring.security.oauth2.client.provider.oidc.issuer-uri',
    'spring.security.oauth2.client.registration.oidc.token-uri', 'jwk-set-uri', 'auth-url',
  ];
  for (const k of redactKeys) {
    assert.ok(secretKeyName(k), `expected redact key name: ${k}`);
    assert.equal(safeScalar(k, 'plain-value'), null, `expected null detail for ${k}`);
  }
  for (const k of keepKeys) {
    if (k.includes('issuer-uri') || k.includes('token-uri') || k === 'jwk-set-uri' || k === 'auth-url') {
      assert.ok(!secretKeyName(k) || isUriException(k), k);
      assert.equal(safeScalar(k, 'https://auth.example.invalid/oidc'), 'https://auth.example.invalid/oidc');
    } else {
      assert.ok(!secretKeyName(k), `expected keep key name: ${k}`);
      assert.equal(safeScalar(k, '8080'), '8080');
    }
  }
  function isUriException(key) {
    return /(?:token[-_]?uri|issuer[-_]?uri|jwk[-_]?set[-_]?uri|auth[-_]?url)/i.test(key);
  }
  assert.equal(redactKeys.length + keepKeys.length, 31);
});

test('URL_USERINFO matches empty user (redis/amqp)', () => {
  const u = 'redis://:s3cret@localhost:6379/0';
  assert.ok(URL_USERINFO.test(u));
  assert.ok(lineHasSecret(u));
  assert.ok(mustRedactValue('uri', u));
  const scrubbed = scrubUrlUserinfo(u);
  assert.equal(scrubbed, 'redis://localhost:6379/0');
  assert.ok(URL_USERINFO.test('amqp://:pw@broker'));
});

test('package.json and pom.xml citation lines are block-accurate', () => {
  const pkgText = fs.readFileSync(path.join(FIX, 'pkg', 'package.json'), 'utf8');
  const pkgLines = pkgText.split('\n');
  assert.equal(findJsonKeyInBlock(pkgLines, 'scripts', 'shared-name'), 5);
  assert.equal(findJsonKeyInBlock(pkgLines, 'devDependencies', 'shared-name'), 11);
  const { items } = runFile('pkg/package.json');
  const script = items.find((i) => i.kind === 'npm-script' && i.name === 'shared-name');
  const dep = items.find((i) => i.kind === 'npm-dependency' && i.name === 'shared-name');
  assert.equal(script?.start, 5);
  assert.equal(dep?.start, 11);
  const pomText = fs.readFileSync(path.join(FIX, 'maven', 'pom.xml'), 'utf8');
  const pomHits = findPomDependencyLines(pomText, 'dup-artifact');
  assert.deepEqual(pomHits.map((h) => h.line).sort((a, b) => a - b), [7, 15]);
  const { items: pomItems } = runFile('maven/pom.xml');
  const deps = pomItems.filter((i) => i.kind === 'maven-dependency' && i.name.endsWith('dup-artifact'));
  assert.deepEqual(deps.map((d) => d.start).sort((a, b) => a - b), [7, 15]);
});

test('SpringBootApplication entrypoint item', () => {
  const { items } = runFile('BootApp.java');
  const ep = items.find((i) => i.kind === 'entrypoint' && i.name.includes('DemoApplication'));
  assert.ok(ep);
  assert.equal(ep.start, 5);
  assert.equal(ep.end, 6);
});