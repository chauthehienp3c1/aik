#!/usr/bin/env node
// Findings: raise a mismatch between two layers, list them, and (a person only) decide them.
//   new     raise a finding: what was expected and what was observed, each with its citation(s)
//   list    one line per finding
//   decide  a person at a terminal records what they decided; an agent must never run it
//   index   regenerate findings/index.md and kb/doc-vs-code.md
import readline from 'node:readline/promises';
import { parseArgs } from 'node:util';
import { isMain, today } from './lib/fs-safe.mjs';
import { resolveWorkspace } from './lib/workspace.mjs';
import { git } from './lib/git.mjs';
import { createFinding, recordDecision, listFindings, stateOf, sideOf, writeGeneratedViews, RESOLUTIONS } from './lib/findings.mjs';
import { writeIndex } from './build-index.mjs';
import { lintWork } from './lint-work.mjs';
import { hint, cliUsage } from './lib/cli-hint.mjs';
import { lockOrExit } from './lib/workspace-lock.mjs';

const USAGE = cliUsage(`Usage:
  node scripts/findings.mjs new --title "..." --expected "..." --expected-cite "<citation>" [--expected-cite ...]
                                --observed "..." --observed-cite "<citation>" [--observed-cite ...]
                                [--affects <path>]... [--raised-by "name"]
  node scripts/findings.mjs list [--open]
  node scripts/findings.mjs decide <F-0001> --resolution ${RESOLUTIONS.join('|')} [--note "..."] [--by "Your Name"]
  node scripts/findings.mjs index
Common: [--workspace <dir>]

A finding is for a mismatch where BOTH sides can be cited: a document and the code, an artifact and its parent, a
change and its scope, two documents. Say each side in one short sentence and cite it ("[source-id] L12-14 "quote"",
"[source@commit] path:10-20", or "[work/PEB-42/story.md] L12-14 "quote""). A gap with one side missing is a
question for kb/open-questions.md instead.
decide   a person records the decision (document-is-wrong, code-is-wrong, intentional, not-a-mismatch). It only runs in
         an interactive terminal; an agent must never run it, edit decision in frontmatter, or close a finding.`);

const multi = { type: 'string', multiple: true };

function main() {
  let args;
  try { args = parseArgs({ options: { workspace: { type: 'string' }, title: { type: 'string' }, expected: { type: 'string' }, 'expected-cite': multi, observed: { type: 'string' }, 'observed-cite': multi, affects: multi, 'raised-by': { type: 'string' }, open: { type: 'boolean' }, resolution: { type: 'string' }, note: { type: 'string' }, by: { type: 'string' }, help: { type: 'boolean' } }, allowPositionals: true, strict: true }); } catch (e) { console.error(`${e.message}\n\n${USAGE}`); process.exit(1); }
  const [cmd, ...rest] = args.positionals;
  if (args.values.help || !cmd) { console.log(USAGE); process.exit(args.values.help ? 0 : 1); }
  const ws = resolveWorkspace(args.values.workspace);
  const v = args.values;
  if (cmd === 'new' || cmd === 'index') lockOrExit(ws, `findings ${cmd}`);
  const refresh = () => { const r = writeGeneratedViews(ws); writeIndex(ws); return r; };

  if (cmd === 'new') {
    const f = createFinding(ws, { title: v.title, expected: v.expected, expectedCites: v['expected-cite'], observed: v.observed, observedCites: v['observed-cite'], affects: v.affects ?? [], raisedBy: v['raised-by'] ?? 'agent' });
    const r = refresh();
    const lint = lintWork(ws).findings.filter((x) => x.file === f.rel && x.level === 'error');
    console.log(`Raised ${f.rel}. It stays open until a person decides it (${hint('findings', `decide ${f.id}`)}).${r.skipped.length ? ` Note: ${r.skipped.join(', ')} is hand-written and was not updated; findings/index.md lists the register.` : ''}`);
    if (lint.length) { console.error(`But it does not lint yet:\n${lint.map((x) => `  line ${x.line} [${x.code}] ${x.msg}`).join('\n')}`); process.exit(1); }
    return;
  }
  if (cmd === 'list') {
    const rows = listFindings(ws).filter((f) => f.data && f.named);
    const shown = rows.filter((f) => !v.open || stateOf(f) !== 'decided');
    if (!shown.length) { console.log(v.open ? 'No open findings.' : 'No findings.'); return; }
    for (const f of shown) console.log(`${f.data.id}  ${stateOf(f) === 'decided' ? `decided: ${f.data.decision.resolution}` : stateOf(f) === 'decision-outdated' ? 'decision out of date' : 'open'}  ${f.data.title}`);
    return;
  }
  if (cmd === 'index') {
    const r = refresh();
    console.log(r.wrote.length ? `Wrote ${r.wrote.join(', ')}.` : 'Generated views already up to date.');
    if (r.skipped.length) console.log(`${r.skipped.join(', ')} is hand-written, so it was left alone.`);
    return;
  }
  if (cmd === 'decide') {
    if (rest.length !== 1) { console.error(USAGE); process.exit(1); }
    if (!process.stdin.isTTY || !process.stdout.isTTY) {
      console.error('This command records a person\'s decision on a finding, so it only runs in an interactive terminal. If you are an agent: do not run it, and do not edit decision or status yourself; ask the person who owns the decision to run it.');
      process.exit(1);
    }
    const id = rest[0];
    const f = listFindings(ws).find((x) => x.data?.id === id);
    if (!f) throw new Error(`no finding ${id}`);
    let by = v.by;
    if (!by) { try { by = git(['config', 'user.name'], { cwd: ws }).trim(); } catch { by = ''; } }
    if (!by) throw new Error('say who you are: --by "Your Name"');
    if (!v.resolution) throw new Error(`--resolution is required (${RESOLUTIONS.join(', ')})`);
    return (async () => {
      console.log(`${id}: ${f.data.title}\n  Expected: ${sideOf(f.body, 'Expected')}\n  Observed: ${sideOf(f.body, 'Observed')}\n`);
      const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
      const answer = await rl.question(`Record "${v.resolution}" as ${by}'s decision? Type the finding id (${id}) to confirm: `);
      rl.close();
      if (answer.trim() !== id) { console.error('Id did not match; nothing recorded.'); process.exit(1); }
      lockOrExit(ws, 'findings decide'); // after the person confirmed: the prompt itself writes nothing
      recordDecision(ws, id, { by, resolution: v.resolution, note: v.note });
      refresh();
      console.log(`Recorded: ${id} decided (${v.resolution}) by ${by} on ${today()}. Acting on it (fixing the document or the code) is a separate change.`);
    })();
  }
  console.error(`Unknown command "${cmd}".\n\n${USAGE}`);
  process.exit(1);
}

if (isMain(import.meta.url)) {
  Promise.resolve().then(main).catch((e) => { console.error(`error: ${e.message}`); process.exit(1); });
}
