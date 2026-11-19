#!/usr/bin/env node
// Keep the one-line review status under each page title in step with the page's review records.
// The line is generated: it tells a reader, in a few words ("Draft · agent-checked 19 Nov 2026 · source 01117ba"), whether a second
// agent and a human have each looked at the page, and whether the page changed after they did.
import fs from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { isMain } from './lib/fs-safe.mjs';
import { loadConfig, loadManifest, loadLocal, resolveWorkspace, groundingMode } from './lib/workspace.mjs';
import { listPages, isPlaceholder, isGenerated } from './lib/kb.mjs';
import { resolveLifecycle } from './lib/lifecycle.mjs';
import { listWork, isArtifact, workBanner } from './lib/work.mjs';
import { ownershipPolicy, bannerInput } from './lib/own.mjs';
import { bannerText, withBanner } from './lib/status.mjs';
import { hint, cliUsage } from './lib/cli-hint.mjs';
import { lockOrExit } from './lib/workspace-lock.mjs';

const USAGE = cliUsage(`Usage: node scripts/sync-status.mjs [--workspace <dir>] [--check]

Writes (or refreshes) the generated one-line review status (inside the <!-- aik:status --> markers) right under
each filled-in page's title, and the banner under the title of each work/ artifact.
  --check   do not write; exit 1 if any banner is missing or out of date
Never edit a banner by hand: it is derived from the verification and human_review records in frontmatter,
which are written only by scripts/verify-stamp.mjs and scripts/review.mjs.`);

export function syncStatus(ws, { check = false } = {}) {
  const config = loadConfig(ws, { check: false });
  const inference = groundingMode(config);
  const changed = [];
  for (const page of listPages(ws)) {
    if (page.error || !page.data || isPlaceholder(page) || isGenerated(page)) continue;
    const banner = bannerText(page.data, page.body, { inference });
    const nextBody = withBanner(page.body, banner);
    if (nextBody === page.body) continue;
    changed.push(page.rel);
    if (!check) {
      const text = page.text.replace(/\r\n?/g, '\n');
      const at = text.length - page.body.length;
      fs.writeFileSync(path.join(ws, page.rel), text.slice(0, at) + nextBody);
    }
  }
  const lc = resolveLifecycle(config);
  const policy = ownershipPolicy(config);
  const ownCtx = fs.existsSync(path.join(ws, 'work')) ? { manifest: loadManifest(ws, { check: false }), local: loadLocal(ws) } : {};
  for (const a of fs.existsSync(path.join(ws, 'work')) ? listWork(ws, lc) : []) {
    if (!isArtifact(a) || a.error || !a.data || !lc.kinds[a.kind]) continue;
    const nextBody = withBanner(a.body, workBanner(a.data, a.body, lc.kinds[a.kind], bannerInput(ws, a, lc.kinds[a.kind], policy, ownCtx)));
    if (nextBody === a.body) continue;
    changed.push(a.rel);
    if (!check) {
      const text = a.text.replace(/\r\n?/g, '\n');
      fs.writeFileSync(path.join(ws, a.rel), text.slice(0, text.length - a.body.length) + nextBody);
    }
  }
  return changed;
}

function main() {
  let args;
  try { args = parseArgs({ options: { workspace: { type: 'string' }, check: { type: 'boolean' }, help: { type: 'boolean' } }, strict: true }); } catch (e) { console.error(`${e.message}\n\n${USAGE}`); process.exit(1); }
  if (args.values.help) { console.log(USAGE); return; }
  const ws = resolveWorkspace(args.values.workspace);
  if (!args.values.check) lockOrExit(ws, 'sync-status');
  const changed = syncStatus(ws, { check: args.values.check });
  if (args.values.check) {
    if (changed.length) { console.error(`Review-status banners are out of date on ${changed.length} page(s):\n  ${changed.join('\n  ')}\nRun: ${hint('sync-status')}`); process.exit(1); }
    console.log('Review-status banners are up to date.');
    return;
  }
  console.log(changed.length ? `Updated the review-status banner on ${changed.length} page(s):\n  ${changed.join('\n  ')}` : 'Review-status banners already up to date.');
}

if (isMain(import.meta.url)) {
  try { main(); } catch (e) { console.error(`error: ${e.message}`); process.exit(1); }
}
