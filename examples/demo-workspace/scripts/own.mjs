#!/usr/bin/env node
// Ownership notes: the owner of an artifact, an ingested document or a code change answers a few questions about it.
//   due      what is waiting for you (your artifacts with no note, an unsigned one, or an outdated one)
//   resolve  map what you typed (a path, a folder, a repo, a GitHub or document URL) to targets on this machine; read-only
//   place    where notes for another repo's documents are kept (asked once per repo, remembered per person)
//   record   validate the questions and answers /aik-own collected and write the note (anyone, including an agent)
//   sign     the owner signs their note (a person at a terminal only)
//   show     print a note, or a block to paste into a pull request description
//   list     one line per note with its state;  index  regenerate or check ownership/index.md
import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline/promises';
import { parseArgs } from 'node:util';
import { isMain, today } from './lib/fs-safe.mjs';
import { loadConfig, loadManifest, loadLocal, resolveWorkspace } from './lib/workspace.mjs';
import { resolveLifecycle } from './lib/lifecycle.mjs';
import { listWork, isArtifact, workState } from './lib/work.mjs';
import { hint, inCursor, cliUsage } from './lib/cli-hint.mjs';
import { syncStatus } from './sync-status.mjs';
import { whoAmI } from './work.mjs';
import { lockOrExit, lockWorkspace } from './lib/workspace-lock.mjs';
import {
  OwnError, OUTCOME, ownershipPolicy, isExpected, placement, setPlacement, resolveInput, recordNote, locateNote,
  noteState, signNote, listNotes, writeIndex, stateWords, bannerInput, LETTERS,
} from './lib/own.mjs';

const USAGE = cliUsage(`Usage:
  node scripts/own.mjs due [--by "Your Name"] [--json]
  node scripts/own.mjs resolve "<path | folder | repo root | GitHub URL | document URL | target>"
  node scripts/own.mjs place [<source-id> --to repo|workspace]
  node scripts/own.mjs record --from <input.json | ->
  node scripts/own.mjs sign <target> [--by "Your Name"]                  (a person, at a terminal)
  node scripts/own.mjs show <target> [--paste]
  node scripts/own.mjs list [--json]
  node scripts/own.mjs index [--check]
Common: [--workspace <dir>]

An ownership note is the owner's answers to a few questions about something they hand over, each with the line it rests on.
Targets: work/<ID>/<kind>.md, <source-id>:<path> (a Markdown file of a registered repo), source:<id> (an ingested document),
pr:<source-id>#<number> (a code pull request) and change:<source-id>@<branch> (the commits of a clone's current branch).
due      lists the artifacts you own whose note is missing, unsigned or outdated; the ones the team expects come first.
resolve  makes no network call: it maps the input to material already cloned or ingested on this machine, or says why not.
place    with no arguments lists where notes go; with a source id and --to it remembers one choice in .aik/local.yaml (not
         committed). repo = in that repo under ownership/, in the same pull request as the document; workspace = in this workspace.
record   writes ownership/<path of the target>.md after checking every quote is word for word in the target. The outcome of each
         answer is worked out here, never taken from the input. It prints the path it wrote. Nothing is committed or pushed.
sign     records that the owner signed their note (a hash of its text, so a later edit shows as invalid). An agent must never run
         it, write the signature, or sign for anyone. aik work approve signs a current unsigned note in the same confirmation.
A note never blocks anything and has no score. It shows what the owner answered, not that they understood it.`);

const ci = (a, b) => String(a).trim().toLowerCase() === String(b).trim().toLowerCase();
const noteWord = { none: 'no note', unsigned: 'not signed', signed: 'signed', outdated: 'outdated' };

function fail(e) {
  console.error(`error: ${e.message}`);
  if (e.hint) console.error(`  ${e.hint}`);
  process.exit(1);
}

function artifactsOf(ws, lc) {
  return fs.existsSync(path.join(ws, 'work')) ? listWork(ws, lc).filter(isArtifact).filter((a) => a.data && lc.kinds[a.kind]) : [];
}

function due(ws, { by, json }) {
  const config = loadConfig(ws);
  const lc = resolveLifecycle(config);
  const policy = ownershipPolicy(config);
  if (policy.mode === 'off') { console.log('Ownership notes are switched off in aik.config.yaml (ownership.mode: off).'); return; }
  const name = whoAmI(ws, by);
  if (!name) throw new Error('say who you are: --by "Your Name" (or set git config user.name)');
  const manifest = loadManifest(ws, { check: false });
  const local = loadLocal(ws);
  const rows = [];
  for (const a of artifactsOf(ws, lc)) {
    const kd = lc.kinds[a.kind];
    if (kd.generated || !ci(a.data.owner, name)) continue;
    const own = bannerInput(ws, a, kd, policy, { local, manifest });
    const state = !own || own.state === 'none' ? 'none' : own.state;
    if (state === 'signed') continue;
    const expected = workState(a.data, a.body).approval === 'current' && isExpected(policy, a, kd);
    const next = state === 'unsigned' ? hint('work', `approve ${a.rel}`) : `${inCursor('/aik-own')} ${a.rel}`;
    rows.push({ target: a.rel, title: a.data.title, kind: a.kind, state, expected, next });
  }
  rows.sort((x, y) => Number(y.expected) - Number(x.expected) || x.target.localeCompare(y.target));
  if (json) { console.log(JSON.stringify(rows, null, 2)); return; }
  if (!rows.length) { console.log(`Nothing is waiting for ${name}.`); return; }
  console.log(`Waiting for ${name} (${rows.length}):`);
  for (const r of rows) console.log(`  ${r.target}  ${r.title}  [${r.kind}; ${noteWord[r.state]}${r.expected ? '; expected' : ''}]\n    next: ${r.next}`);
}

function placeCmd(ws, id, to) {
  const config = loadConfig(ws);
  const manifest = loadManifest(ws, { check: false });
  if (id !== undefined) {
    if (to === undefined) throw new Error('say where: --to repo (in that repo, in the same pull request as the document) or --to workspace');
    setPlacement(ws, id, to);
    console.log(`Notes for "${id}" documents will be kept ${to === 'repo' ? `in that repo under ownership/ (nothing is committed or pushed there)` : 'in this workspace under ownership/'}. Remembered in .aik/local.yaml (not committed).`);
    return;
  }
  if (to !== undefined) throw new Error('give the source id the choice is for: place <source-id> --to repo|workspace');
  const local = loadLocal(ws);
  console.log(`Team default (ownership.place_default in aik.config.yaml): ${config.ownership?.place_default ?? 'ask'}`);
  const repos = manifest.sources.filter((s) => s.type === 'repo');
  if (!repos.length) console.log('No repo is registered, so no placement is needed yet.');
  for (const s of repos) {
    const mine = local.ownership?.place?.[s.id];
    console.log(`  ${s.id}: ${placement(config, local, s.id)}${mine ? ' (your choice)' : ''}`);
  }
}

function readInput(from) {
  const text = from === '-' ? fs.readFileSync(0, 'utf8') : fs.readFileSync(path.resolve(from), 'utf8');
  if (text.length > 1024 * 1024) throw new Error('the input is over 1 MB; a note has a few short questions');
  try { return JSON.parse(text); } catch (e) { throw new Error(`the input is not valid JSON: ${e.message}`); }
}

function record(ws, from) {
  const r = recordNote(ws, readInput(from));
  if (r.problems.length) {
    console.error(`Nothing was written. ${r.problems.length} problem(s):\n${r.problems.map((p) => `  - ${p}`).join('\n')}`);
    if (r.hint) console.error(`  ${r.hint}`);
    process.exit(1);
  }
  syncStatus(ws);
  const unsure = r.note.items.filter((i) => i.outcome === OUTCOME.unsure).length;
  const where = r.root === ws ? 'this workspace' : `the repo "${r.note.target.sourceId}" (nothing is committed or pushed there: add it to your pull request)`;
  console.log(`Recorded the ownership note for ${r.note.target.id}: ${r.note.items.length} answers, ${unsure} not sure.\n  Written to ${r.abs}\n  Kept in ${where}.`);
  console.log(`Next, ${r.note.data.owner} signs it at a terminal: ${r.note.target.type === 'work' ? `${hint('work', `approve ${r.note.target.rel}`)} (signs the note in the same confirmation) or ` : ''}${hint('own', `sign ${r.note.target.id}`)}`);
  if (r.note.target.type === 'pr' || r.note.target.type === 'change') console.log(`For the pull request description: ${hint('own', `show ${r.note.target.id} --paste`)}`);
}

function findNote(ws, targetStr) {
  const config = loadConfig(ws, { check: false });
  const loc = locateNote(ws, targetStr, { config });
  if (!loc.exists) throw new OwnError(`there is no note for ${loc.target.id} at ${loc.rel}`, { hint: `Record one: ${inCursor('/aik-own')} ${loc.target.id}` });
  return loc;
}

function showItems(parsed) {
  const out = [];
  for (const it of parsed.items) {
    out.push(`  ${it.n}. ${it.focus}: ${it.question}`);
    out.push(`     answer: ${it.type === 'choice' ? (it.answer === 0 ? 'not sure' : `${LETTERS[it.answer - 1]}. ${it.options[it.answer - 1]}`) : (it.answer || 'not sure')}   [${it.outcome}]`);
    out.push(`     rests on (${it.loc} L${it.line}): "${it.quote}"`);
  }
  return out.join('\n');
}

const askInTerminal = async (question) => {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  try { return await rl.question(question); } finally { rl.close(); }
};

async function sign(ws, targetStr, by) {
  if (!process.stdin.isTTY || !process.stdout.isTTY) {
    console.error('This command records that a person signed their ownership note, so it only runs in an interactive terminal. If you are an agent: do not run it, and do not write a signature yourself, or tell a user a note is signed for them; ask the owner to run it.');
    process.exit(1);
  }
  await signWithAnswer(ws, targetStr, { by, ask: askInTerminal });
}

/**
 * Record the owner's signature on their note, after they type its title. Nothing is locked while the question waits; once they have
 * answered, the workspace write lock is taken and the note is read again: if it changed (or its quoted lines went out of date) since it was
 * shown, nothing is written. `ask(question)` returns the answer; `onLocked` runs once the lock is held (a seam for tests).
 */
export async function signWithAnswer(ws, targetStr, { by, ask, onLocked = () => {} }) {
  const loc = findNote(ws, targetStr);
  const name = whoAmI(ws, by);
  if (!name) throw new Error('say who you are: --by "Your Name"');
  const s = noteState(ws, loc.abs);
  if (s.broken) throw new OwnError(`${loc.rel} is not a valid note: ${s.problems[0]}`);
  const d = s.parsed.data;
  if (!ci(d.owner, name)) throw new OwnError(`this note belongs to ${d.owner}; only they sign it`);
  if (s.fresh === 'outdated') throw new OwnError(`lines the note quotes have changed (item ${s.staleItems.join(', ')}), so it cannot be signed as it is`, { hint: `Answer again: ${inCursor('/aik-own')} ${d.target}` });
  console.log(`${d.title}\n${showItems(s.parsed)}\n`);
  const textAtShow = fs.readFileSync(loc.abs, 'utf8');
  const answer = await ask(`You are about to record that ${name} gave these answers about ${d.target} in their own words and choices.\nType the note title ("${d.title}") to confirm: `);
  if (answer.trim() !== d.title) throw new Error('Title did not match; nothing recorded.');
  const release = lockWorkspace(ws, 'own sign');
  try {
    onLocked();
    const now = noteState(ws, loc.abs);
    if (fs.readFileSync(loc.abs, 'utf8') !== textAtShow || now.broken || now.fresh !== 'current') throw new Error(`${loc.rel} changed while you were deciding (or the lines it quotes did), so nothing was signed. Read it again and run the command again.`);
    signNote(ws, loc.abs, name);
    syncStatus(ws);
    console.log(`Recorded: the ownership note for ${d.target} signed by ${name} on ${today()}. Commit the change as part of your pull request.`);
  } finally {
    release();
  }
}

function show(ws, targetStr, paste) {
  const loc = findNote(ws, targetStr);
  const s = noteState(ws, loc.abs);
  if (s.broken) throw new OwnError(`${loc.rel} is not a valid note: ${s.problems[0]}`);
  const d = s.parsed.data;
  if (!paste) {
    console.log(`${fs.readFileSync(loc.abs, 'utf8').replace(/\n*$/, '\n')}\nState: ${stateWords({ state: s })}${s.staleItems.length ? ` (item ${s.staleItems.join(', ')} quote lines that changed)` : ''}`);
    return;
  }
  const signed = s.signed === 'current' ? `signed by ${d.signed.signed_by} on ${d.signed.date}` : 'not signed yet';
  console.log([
    `**Ownership note** (aik): ${d.target}`,
    `Owner: ${d.owner}, ${d.date}, ${signed}.`,
    ...s.parsed.items.map((it) => `- ${it.focus}: ${it.outcome}`),
    `Full note: ${loc.rel}${loc.root === ws ? ' in the aik workspace' : ` in ${d.target.split(':')[0]}`}`,
  ].join('\n'));
}

function list(ws, json) {
  const { notes, notScanned } = listNotes(ws);
  const rows = notes.map((n) => {
    const d = n.state.parsed?.data;
    return { store: n.store, note: `ownership/${n.rel}`, target: d?.target ?? null, owner: d?.owner ?? null, date: d?.date ?? null, state: stateWords(n), signed: n.state.signed, fresh: n.state.fresh, notSure: n.state.broken ? null : n.state.parsed.items.filter((i) => i.outcome === OUTCOME.unsure).length, problems: n.state.problems };
  });
  if (json) { console.log(JSON.stringify({ notes: rows, notScanned }, null, 2)); return; }
  if (!rows.length) console.log(`No ownership notes yet. ${inCursor('/aik-own')} to write one.`);
  for (const r of rows) console.log(`${r.note}  ${r.target ?? '(unreadable)'}  [${r.owner ?? '?'}; ${r.date ?? '?'}; ${r.state}${r.notSure ? `; ${r.notSure} not sure` : ''}]${r.store === 'workspace' ? '' : `  (in ${r.store})`}`);
  if (notScanned.length) console.log(`Not scanned on this machine (no clone registered): ${notScanned.join(', ')}`);
}

async function main() {
  let args;
  try { args = parseArgs({ options: { workspace: { type: 'string' }, from: { type: 'string' }, to: { type: 'string' }, by: { type: 'string' }, json: { type: 'boolean' }, paste: { type: 'boolean' }, check: { type: 'boolean' }, help: { type: 'boolean' } }, allowPositionals: true, strict: true }); } catch (e) { console.error(`${e.message}\n\n${USAGE}`); process.exit(1); }
  const [cmd, ...rest] = args.positionals;
  const v = args.values;
  if (v.help || !cmd) { console.log(USAGE); process.exit(v.help ? 0 : 1); }
  const ws = resolveWorkspace(v.workspace);
  const usage = () => { console.error(USAGE); process.exit(1); };
  try {
    if (['place', 'record'].includes(cmd) || (cmd === 'index' && !v.check)) lockOrExit(ws, `own ${cmd}`);
    if (cmd === 'due') { if (rest.length) usage(); due(ws, { by: v.by, json: v.json }); return; }
    if (cmd === 'resolve') {
      if (rest.length !== 1) usage();
      const r = resolveInput(ws, rest[0]);
      console.log(JSON.stringify(r, null, 2));
      process.exit(r.problem ? 1 : 0);
    }
    if (cmd === 'place') { if (rest.length > 1) usage(); placeCmd(ws, rest[0], v.to); return; }
    if (cmd === 'record') { if (rest.length || !v.from) usage(); record(ws, v.from); return; }
    if (cmd === 'sign') { if (rest.length !== 1) usage(); await sign(ws, rest[0], v.by); return; }
    if (cmd === 'show') { if (rest.length !== 1) usage(); show(ws, rest[0], v.paste); return; }
    if (cmd === 'list') { if (rest.length) usage(); list(ws, v.json); return; }
    if (cmd === 'index') {
      if (rest.length) usage();
      const r = writeIndex(ws, { check: v.check });
      if (v.check) {
        if (r.stale) { console.error(`ownership/index.md is out of date. Run: ${hint('own', 'index')}`); process.exit(1); }
        console.log('ownership/index.md is up to date.');
        return;
      }
      console.log(r.wrote ? 'Wrote ownership/index.md.' : 'ownership/index.md already up to date.');
      return;
    }
  } catch (e) {
    if (e instanceof OwnError) fail(e);
    throw e;
  }
  console.error(`Unknown command "${cmd}".\n\n${USAGE}`);
  process.exit(1);
}

if (isMain(import.meta.url)) {
  main().catch((e) => { console.error(`error: ${e.message}`); process.exit(1); });
}

