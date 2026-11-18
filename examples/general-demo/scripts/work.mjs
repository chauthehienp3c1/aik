#!/usr/bin/env node
// Create, list and approve work artifacts (work/<ID>/<kind>.md).
//   new      scaffold an artifact from templates/work/<kind>.md (anyone, including an agent)
//   list     one line per artifact: kind, owner, tier, approval state
//   approve  the owner records that they read it and stand behind it (a person at a terminal only)
import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline/promises';
import { parseArgs } from 'node:util';
import { isMain, safeJoin, today, NAME_RE, sha256File } from './lib/fs-safe.mjs';
import { loadConfig, resolveWorkspace } from './lib/workspace.mjs';
import { git } from './lib/git.mjs';
import { stringify } from './lib/yaml-lite.mjs';
import { splitFrontmatter } from './lib/frontmatter.mjs';
import { setFrontmatterBlock } from './lib/status.mjs';
import { resolveLifecycle, assertWorkId, artifactPath, parseArtifactFileName, budgetWords } from './lib/lifecycle.mjs';
import { listWork, isArtifact, workHash, workState, leftOutFile, bodyWords } from './lib/work.mjs';
import { leftOutState } from './lib/left-out.mjs';
import { lintWork } from './lint-work.mjs';
import { syncStatus } from './sync-status.mjs';
import { hint, inCursor, cliUsage } from './lib/cli-hint.mjs';
import { ownershipPolicy, isExpected, noteState, signNote, workNoteFile, OUTCOME } from './lib/own.mjs';
import { lockOrExit, lockWorkspace } from './lib/workspace-lock.mjs';

const USAGE = cliUsage(`Usage:
  node scripts/work.mjs new <kind> <ID> [--role <role>] [--title "..."] [--owner "Name"] [--origin "..."]
                            [--parent work/<ID>/<kind>.md] [--derived-from <source-id>] [--tier small|medium|high]
  node scripts/work.mjs list
  node scripts/work.mjs approve <work/ID/kind.md> [--by "Your Name"]       (a person, at a terminal)
Common: [--workspace <dir>]

new      writes work/<ID>/<kind>.md from templates/work/<kind>.md, with the frontmatter filled in. The kinds, and the
         sections each one needs, come from the lifecycle block of aik.config.yaml (engine defaults if absent).
         <ID> names a folder under work/, so it is letters, digits, dots, hyphens and underscores only.
approve  records that the owner has read the artifact and stands behind it, with a hash of its text, so editing it
         afterwards shows the approval as out of date. For a slim artifact it also requires an up-to-date left-out list.
         When you have an unsigned, current ownership note for it (/aik-own), the same confirmation signs it too.
         An agent must never run it, edit approval in frontmatter, or tell a user an artifact is approved for them.`);

export function whoAmI(ws, given) {
  if (given) return given.trim();
  try { return git(['config', 'user.name'], { cwd: ws }).trim(); } catch { return ''; }
}

export function newArtifact(ws, { kind, id, role, title, owner, origin, parent, derivedFrom, tier }) {
  const config = loadConfig(ws);
  const lc = resolveLifecycle(config);
  if (!NAME_RE.test(kind ?? '') || !lc.kinds[kind]) throw new Error(`Unknown kind "${kind}". Known kinds: ${Object.keys(lc.kinds).filter((k) => lc.kinds[k].enabled !== false).join(', ')}`);
  if (lc.kinds[kind].enabled === false) throw new Error(`Kind "${kind}" is disabled in the lifecycle block of aik.config.yaml`);
  assertWorkId(id);
  const file = artifactPath(ws, lc, id, kind, role); // validates role and keeps the path under work/<ID>/
  if (role && !config.roles.includes(role)) throw new Error(`Unknown role "${role}" (known: ${config.roles.join(', ')})`);
  if (fs.existsSync(file)) throw new Error(`${path.relative(ws, file)} already exists`);
  if (!owner) throw new Error('say who owns it: --owner "Name" (the person who stands behind this; for a generated artifact, whoever asked for it)');
  if (parent !== undefined) {
    const m = /^work\/([A-Za-z0-9][A-Za-z0-9._-]{0,63})\/([a-z0-9][a-z0-9-]*)\.md$/.exec(parent);
    if (!m || m[1].includes('..') || !fs.existsSync(path.join(ws, parent))) throw new Error(`--parent must be an existing artifact like work/<ID>/<kind>.md (got "${parent}")`);
    const pk = parseArtifactFileName(lc, `${m[2]}.md`)?.kind ?? m[2].replace(/-[a-z0-9-]+$/, '');
    if (lc.kinds[kind].parents.length && !lc.kinds[kind].parents.includes(pk)) throw new Error(`a ${kind} hangs off ${lc.kinds[kind].parents.join(' or ')}, not a ${pk}`);
  }
  if (tier !== undefined && !lc.tiers.levels.includes(tier)) throw new Error(`--tier must be one of ${lc.tiers.levels.join(', ')}`);
  const tplRel = lc.kinds[kind].template;
  const tpl = safeJoin(ws, tplRel);
  if (!fs.existsSync(tpl)) throw new Error(`No template at ${tplRel}. A kind added in config needs its template there (body only, with # {{title}} and the required sections).`);
  const heading = (title ?? `${id} ${kind}`).replace(/\s+/g, ' ').trim().slice(0, 120);
  const fm = {
    title: heading, kind, owner: owner.trim(), origin: (origin ?? `${id}`).trim(),
    ...(parent ? { parent } : {}), ...(derivedFrom ? { derived_from: derivedFrom } : {}),
    ...(tier ? { tier } : {}), ...(role ? { role } : {}),
  };
  const body = fs.readFileSync(tpl, 'utf8').replace(/\{\{title\}\}/g, heading);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, `---\n${stringify(fm).trimEnd()}\n---\n\n${body.replace(/^\n+/, '')}`, { flag: 'wx' });
  syncStatus(ws);
  return path.relative(ws, file).split(path.sep).join('/');
}

/** The part that is not interactive: writes the record. Exported for tests; the CLI wraps it in the person check. */
export function recordApproval(ws, rel, name, date = today()) {
  const file = path.join(ws, rel);
  const text = fs.readFileSync(file, 'utf8');
  const { data, body } = splitFrontmatter(text);
  if (!data) throw new Error(`${rel} has no frontmatter`);
  fs.writeFileSync(file, setFrontmatterBlock(text, 'approval', { approved_by: name, date, content_hash: workHash(data, body) }));
  syncStatus(ws);
  const next = splitFrontmatter(fs.readFileSync(file, 'utf8'));
  return workState(next.data, next.body);
}

function list(ws) {
  const lc = resolveLifecycle(loadConfig(ws));
  const arts = listWork(ws, lc).filter(isArtifact).filter((a) => a.data);
  if (!arts.length) { console.log(`No work artifacts yet. Create one with: ${hint('work', 'new <kind> <ID> --owner "Name"')}`); return; }
  for (const a of arts) {
    const st = workState(a.data, a.body);
    const appr = st.approval === 'current' ? `approved by ${a.data.approval.approved_by}` : st.approval === 'outdated' ? 'edited since approval' : 'not approved';
    const kd = lc.kinds[a.kind];
    const words = kd ? `${bodyWords(a.body, a.bodyStartLine)}/${budgetWords(lc, a.kind)} words` : 'unknown kind';
    console.log(`${a.rel}  ${a.data.title}  [${a.kind}${a.data.tier ? `, ${a.data.tier}` : ''}; owner ${a.data.owner}; ${words}; ${appr}]`);
  }
}

const askInTerminal = async (question) => {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  try { return await rl.question(question); } finally { rl.close(); }
};

const fingerprint = (files) => files.map((f) => (f && fs.existsSync(f) ? sha256File(f) : 'none')).join(' ');

/**
 * Record that the owner approved an artifact, after they type its title. Nothing is locked while the question waits; once they have
 * answered, the workspace write lock is taken and the files they were shown (the artifact, its left-out list, an ownership note
 * signed in the same step) are checked again: if any changed meanwhile nothing is written. `ask(question)` returns the answer;
 * `onLocked` runs once the lock is held (a seam for tests).
 */
export async function approveWithAnswer(ws, relArg, { by, ask, onLocked = () => {} }) {
  const rel = path.relative(ws, path.resolve(ws, relArg)).split(path.sep).join('/');
  if (!/^work\/[^/]+\/[^/]+\.md$/.test(rel) || !fs.existsSync(path.join(ws, rel))) throw new Error('give an existing artifact like work/PEB-42/story.md');
  const name = whoAmI(ws, by);
  if (!name) throw new Error('say who you are: --by "Your Name"');
  const lc = resolveLifecycle(loadConfig(ws));
  const art = listWork(ws, lc).find((a) => a.rel === rel);
  if (!art || !isArtifact(art) || !art.data) throw new Error(`${rel} is not a readable artifact`);
  const lint = lintWork(ws);
  const own = lint.findings.filter((f) => f.file === rel && f.level === 'error');
  if (own.length) { throw new Error(`${rel} has lint errors; fix them before approving:\n${own.map((f) => `  line ${f.line} [${f.code}] ${f.msg}`).join('\n')}`); }
  let seen = '';
  if (art.data.derived_from) {
    const lo = leftOutState(ws, art);
    if (lo.state !== 'current') { throw new Error(`${rel} is a slim artifact: approve it only after reading what it left out. ${lo.state === 'missing' ? 'There is no left-out list.' : `The left-out list is out of date (${lo.why}).`} Run: ${hint('left-out', rel)}`); }
    seen = `It leaves out ${lo.result.uncited.length} block(s) of the original (${lo.result.piles.cues.length} look like a rule, limit or number): see work/${art.id}/${leftOutFile(art.file)}.\n`;
  }
  // an ownership note of this owner's that is current and unsigned is signed in the same confirmation
  const policy = ownershipPolicy(loadConfig(ws));
  const noteFile = workNoteFile(ws, rel);
  const note = noteFile ? noteState(ws, noteFile) : null;
  const signs = note && !note.broken && note.signed === 'none' && note.fresh === 'current' && String(note.parsed.data.owner).trim().toLowerCase() === name.toLowerCase() ? note.parsed.items : null;
  if (signs) seen += `This also signs your ownership note (${signs.length} answers, ${signs.filter((i) => i.outcome === OUTCOME.unsure).length} not sure).\n`;
  const shown = () => fingerprint([path.join(ws, rel), art.data.derived_from ? path.join(ws, 'work', art.id, leftOutFile(art.file)) : null, noteFile]);
  const shownAt = shown();
  const answer = await ask(`You are about to record that ${name} has read ${rel} and stands behind it.\n${seen}Type the title ("${art.data.title}") to confirm: `);
  if (answer.trim() !== art.data.title) throw new Error('Title did not match; nothing recorded.');
  const release = lockWorkspace(ws, 'work approve');
  try {
    onLocked();
    if (shown() !== shownAt) throw new Error(`${rel} (or the left-out list or ownership note shown with it) changed while you were deciding, so nothing was recorded. Read it again and run the command again.`);
    recordApproval(ws, rel, name);
    if (signs) { signNote(ws, noteFile, name); syncStatus(ws); }
    console.log(`Recorded: ${rel} approved by ${name} on ${today()}${signs ? ', and your ownership note signed' : ''}. Commit the change as part of your pull request.`);
    const hasCurrentNote = note && !note.broken && note.signed === 'current' && note.fresh === 'current';
    if (!signs && !hasCurrentNote && isExpected(policy, art, lc.kinds[art.kind])) console.log(`The team expects an ownership note for this ${art.kind}: ${inCursor('/aik-own')} ${rel} when you can. Nothing is blocked.`);
  } finally {
    release();
  }
}

async function main() {
  let args;
  try { args = parseArgs({ options: { workspace: { type: 'string' }, role: { type: 'string' }, title: { type: 'string' }, owner: { type: 'string' }, origin: { type: 'string' }, parent: { type: 'string' }, 'derived-from': { type: 'string' }, tier: { type: 'string' }, by: { type: 'string' }, help: { type: 'boolean' } }, allowPositionals: true, strict: true }); } catch (e) { console.error(`${e.message}\n\n${USAGE}`); process.exit(1); }
  const [cmd, ...rest] = args.positionals;
  if (args.values.help || !cmd) { console.log(USAGE); process.exit(args.values.help ? 0 : 1); }
  const ws = resolveWorkspace(args.values.workspace);
  const v = args.values;
  if (cmd === 'list') { list(ws); return; }
  if (cmd === 'new') lockOrExit(ws, 'work new'); // approve locks only after the owner has confirmed
  if (cmd === 'new') {
    if (rest.length !== 2) { console.error(USAGE); process.exit(1); }
    const rel = newArtifact(ws, { kind: rest[0], id: rest[1], role: v.role, title: v.title, owner: v.owner ?? whoAmI(ws), origin: v.origin, parent: v.parent, derivedFrom: v['derived-from'], tier: v.tier });
    console.log(`Created ${rel}. Fill in each section (short: a reader should finish it in a minute or two), then run ${hint('lint-work')}.`);
    return;
  }
  if (cmd === 'approve') {
    if (rest.length !== 1) { console.error(USAGE); process.exit(1); }
    if (!process.stdin.isTTY || !process.stdout.isTTY) {
      console.error('This command records that a person approved an artifact, so it only runs in an interactive terminal. If you are an agent: do not run it, and do not edit approval yourself; ask the owner to run it.');
      process.exit(1);
    }
    await approveWithAnswer(ws, rest[0], { by: v.by, ask: askInTerminal });
    return;
  }
  console.error(`Unknown command "${cmd}".\n\n${USAGE}`);
  process.exit(1);
}

if (isMain(import.meta.url)) {
  main().catch((e) => { console.error(`error: ${e.message}`); process.exit(1); });
}
