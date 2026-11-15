#!/usr/bin/env node
// Builds the FICTIONAL "pebble-api" git repository that the demo workspace's pages refer to,
// so you can register it and watch check-stale give confirmed answers:
//
//   node examples/make-pebble-api.mjs /tmp/pebble-api
//   # in a copy of examples/demo-workspace, put the clone path in .atlas/local.yaml:
//   #   repo_paths:
//   #     pebble-api: /tmp/pebble-api
//   node scripts/check-stale.mjs
//
// Dates, authors and contents are fixed, so the commit hashes are the same on every run.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const dest = process.argv[2];
if (!dest) { console.error('usage: node examples/make-pebble-api.mjs <empty-directory>'); process.exit(1); }
const root = path.resolve(dest);
if (fs.existsSync(root) && fs.readdirSync(root).length) { console.error(`${root} is not empty`); process.exit(1); }
fs.mkdirSync(root, { recursive: true });

const git = (args, env = {}) => execFileSync('git', args, { cwd: root, env: { ...process.env, ...env }, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
const put = (rel, text) => { const f = path.join(root, rel); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, text); };
const AUTHORS = {
  ada: { GIT_AUTHOR_NAME: 'Ada Example', GIT_AUTHOR_EMAIL: 'ada@example.invalid', GIT_COMMITTER_NAME: 'Ada Example', GIT_COMMITTER_EMAIL: 'ada@example.invalid' },
  ben: { GIT_AUTHOR_NAME: 'Ben Sample', GIT_AUTHOR_EMAIL: 'ben@example.invalid', GIT_COMMITTER_NAME: 'Ben Sample', GIT_COMMITTER_EMAIL: 'ben@example.invalid' },
};
function commit(msg, who, date) {
  git(['add', '-A']);
  git(['commit', '-q', '-m', msg], { ...AUTHORS[who], GIT_AUTHOR_DATE: `${date}T10:00:00Z`, GIT_COMMITTER_DATE: `${date}T10:00:00Z` });
  return git(['rev-parse', 'HEAD']).trim();
}

git(['init', '-q', '-b', 'main']);
git(['config', 'commit.gpgsign', 'false']);

// --- commit 1: first version of ordering
put('README.md', '# pebble-api (FICTIONAL)\n\nBackend for Pebble Pizza online ordering. Not a real project.\n\nRun: `npm install && npm run dev`. Test: `npm test`.\n');
put('package.json', '{ "name": "pebble-api", "scripts": { "dev": "tsx src/server.ts", "test": "vitest run" } }\n');
put('src/server.ts', "import { placeOrder } from './orders/checkout';\n// POST /orders -> placeOrder(cart, customer)\nexport const routes = { 'POST /orders': placeOrder };\n");
put('src/orders/lifecycle.ts', [
  "export type OrderStatus = 'placed' | 'paid' | 'accepted' | 'preparing' | 'ready' | 'out_for_delivery' | 'delivered' | 'cancelled';",
  'export const transitions: Record<OrderStatus, OrderStatus[]> = {',
  "  placed: ['paid', 'cancelled'],",
  "  paid: ['accepted', 'cancelled'],",
  "  accepted: ['preparing', 'cancelled'],",
  "  preparing: ['ready'],",
  "  ready: ['out_for_delivery'],",
  "  out_for_delivery: ['delivered'],",
  '  delivered: [],',
  '  cancelled: [],',
  '};',
  '',
].join('\n'));
put('src/payments/charge.ts', [
  "import { provider } from './provider';",
  '// One attempt, no retry: a provider error fails the whole checkout.',
  'export async function charge(orderId: string, cents: number) {',
  '  return provider.charge({ reference: orderId, amount: cents });',
  '}',
  '',
].join('\n'));
put('src/orders/checkout.ts', [
  "import { charge } from '../payments/charge';",
  "import { enqueueTicket } from '../kitchen/tickets';",
  'export async function placeOrder(cart: Cart, customer: Customer) {',
  "  if (cart.items.length === 0) throw new Error('empty cart');",
  "  const order = await createOrder(cart, customer, 'placed');",
  '  await charge(order.id, order.totalCents);',
  "  await setStatus(order.id, 'paid');",
  '  await enqueueTicket(order.id); // kitchen sees it when it is paid',
  '  return order;',
  '}',
  '',
].join('\n'));
put('src/kitchen/tickets.ts', "// Kitchen tickets are published to the 'kitchen-tickets' queue; the kitchen display app consumes it.\nexport async function enqueueTicket(orderId: string) { await queue.publish('kitchen-tickets', { orderId }); }\n");
put('src/notifications/sms.ts', "export async function notifyReady(orderId: string) { /* sends an SMS when status becomes 'ready' */ }\n");
put('tests/checkout.test.ts', "import { placeOrder } from '../src/orders/checkout';\n// covers: empty cart rejected, happy path creates a paid order\n");
put('.github/workflows/ci.yml', 'name: ci\non: [pull_request]\njobs:\n  test:\n    runs-on: ubuntu-latest\n    steps:\n      - uses: actions/checkout@v4\n      - run: npm ci && npm test\n');
const c1 = commit('Add ordering: checkout, lifecycle, kitchen tickets', 'ada', '2026-09-01');

// --- commit 2: notifications
put('src/notifications/sms.ts', "export async function notifyReady(orderId: string) { /* sends an SMS when status becomes 'ready' */ }\nexport async function notifyOutForDelivery(orderId: string) { /* SMS with a tracking link */ }\n");
const c2 = commit('Notify customer when the order is out for delivery', 'ben', '2026-10-05');

// --- commit 3: payment retry (changes behaviour under src/payments/)
put('src/payments/charge.ts', [
  "import { provider } from './provider';",
  '// One retry after a transient provider error (HTTP 5xx or timeout); other errors fail the checkout.',
  'export async function charge(orderId: string, cents: number) {',
  '  try {',
  '    return await provider.charge({ reference: orderId, amount: cents });',
  '  } catch (e) {',
  '    if (!isTransient(e)) throw e;',
  '    return provider.charge({ reference: orderId, amount: cents });',
  '  }',
  '}',
  '',
].join('\n'));
const c3 = commit('Retry the card charge once on transient provider errors', 'ada', '2026-11-03');

console.log(JSON.stringify({ path: root, commits: { c1, c2, c3 }, short: { c1: c1.slice(0, 7), c2: c2.slice(0, 7), c3: c3.slice(0, 7) } }, null, 2));
