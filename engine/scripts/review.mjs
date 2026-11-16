#!/usr/bin/env node
// A team member records that they have read and checked a page. For people only: it refuses to run
// unless a person is at an interactive terminal, and asks them to type the page title. An agent must
// never run this, edit human_review in frontmatter, or tell a user a page is reviewed on their behalf.
import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline/promises';
import { parseArgs } from 'node:util';
import { isMain, today } from './lib/fs-safe.mjs';
import { resolveWorkspace } from './lib/workspace.mjs';
import { git } from './lib/git.mjs';
import { splitFrontmatter } from './lib/frontmatter.mjs';
import { contentHash, setFrontmatterBlock, reviewState } from './lib/status.mjs';
import { syncStatus } from './sync-status.mjs';
import { writeIndex } from './build-index.mjs';
import { lintWorkspace } from './lint-kb.mjs';
import { cliUsage } from './lib/cli-hint.mjs';
import { lockOrExit } from './lib/workspace-lock.mjs';

const USAGE = cliUsage(`Usage: node scripts/review.mjs <kb/page.md> [--by "Your Name"] [--workspace <dir>]

Run by a team member, in a terminal, after reading the page and spot-checking it against its sources.
Records human_review (who, when, and a hash of the page text) and refreshes the page's status banner.
The record shows as out of date if the page is edited afterwards. It is a speed bump against an agent
doing this by accident, not authentication: reviews are visible in the pull request diff.`);

/** The part that is not interactive: writes the record. Exported for tests; the CLI wraps it in the person check. */
export function recordReview(ws, pageRel, name, date = today()) {
  const file = path.join(ws, pageRel);
  const text = fs.readFileSync(file, 'utf8');
  const { data, body } = splitFrontmatter(text);
  if (!data || data.status === 'placeholder') throw new Error(`${pageRel} is a placeholder; there is nothing to review`);
  const next = setFrontmatterBlock(text, 'human_review', { reviewed_by: name, date, content_hash: contentHash(data, body) });
  fs.writeFileSync(file, next);
  syncStatus(ws);
  writeIndex(ws);
  return reviewState(splitFrontmatter(fs.readFileSync(file, 'utf8')).data, splitFrontmatter(fs.readFileSync(file, 'utf8')).body);
}

async function main() {
  let args;
  try { args = parseArgs({ options: { workspace: { type: 'string' }, by: { type: 'string' }, help: { type: 'boolean' } }, allowPositionals: true, strict: true }); } catch (e) { console.error(`${e.message}\n\n${USAGE}`); process.exit(1); }
  if (args.values.help || args.positionals.length !== 1) { console.log(USAGE); process.exit(args.values.help ? 0 : 1); }
  if (!process.stdin.isTTY || !process.stdout.isTTY) {
    console.error('This command records that a person reviewed a page, so it only runs in an interactive terminal. If you are an agent: do not run it, and do not edit human_review yourself; ask the user to run it.');
    process.exit(1);
  }
  const ws = resolveWorkspace(args.values.workspace);
  const rel = path.relative(ws, path.resolve(ws, args.positionals[0])).split(path.sep).join('/');
  if (!/^kb\/.+\.md$/.test(rel) || !fs.existsSync(path.join(ws, rel))) throw new Error('give an existing page under kb/');
  let name = args.values.by;
  if (!name) { try { name = git(['config', 'user.name'], { cwd: ws }).trim(); } catch { name = ''; } }
  if (!name) throw new Error('say who you are: --by "Your Name"');
  const lint = lintWorkspace(ws);
  const own = lint.findings.filter((f) => f.file === rel && f.level === 'error');
  if (own.length) { console.error(`${rel} has lint errors; fix them before reviewing:\n${own.map((f) => `  line ${f.line} [${f.code}] ${f.msg}`).join('\n')}`); process.exit(1); }
  const { data } = splitFrontmatter(fs.readFileSync(path.join(ws, rel), 'utf8'));
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  const answer = await rl.question(`You are about to record that ${name} has read ${rel} and checked it against its sources.\nType the page title ("${data.title}") to confirm: `);
  rl.close();
  if (answer.trim() !== data.title) { console.error('Title did not match; nothing recorded.'); process.exit(1); }
  lockOrExit(ws, 'review'); // after the person confirmed
  recordReview(ws, rel, name);
  console.log(`Recorded: ${rel} reviewed by ${name} on ${today()}. Commit the change as part of your pull request.`);
}

if (isMain(import.meta.url)) {
  main().catch((e) => { console.error(`error: ${e.message}`); process.exit(1); });
}
