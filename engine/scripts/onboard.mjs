#!/usr/bin/env node
// Where one person is in /aik-onboard, so the next session continues exactly there (the skill reads it at Step 0 and records at every stop).
//   node scripts/onboard.mjs status [--json]                 where you stopped, what is next, and anything the progress claims that is no longer true
//   node scripts/onboard.mjs mark intake [--answered a,b]    the intake was asked (the questions, not the answers)
//   node scripts/onboard.mjs mark stage <1-4> [--pages p,q]  a stage's stop point was reached, with the kb pages it wrote
//   node scripts/onboard.mjs mark chunk <role> <n> [--pages] a chunk of a role's Stage 3 guide is done
//   node scripts/onboard.mjs mark finish | mark site built|later|already
//   node scripts/onboard.mjs reset [--stage N]               forget it all, or start again from stage N
// Per person and per clone: .aik/onboard/progress.json, git-ignored. The roles and the first task are read from the /aik-explore record.
import { parseArgs } from 'node:util';
import { resolveWorkspace } from './lib/workspace.mjs';
import { isMain } from './lib/fs-safe.mjs';
import { cliUsage } from './lib/cli-hint.mjs';
import { lockOrExit } from './lib/workspace-lock.mjs';
import {
  STATE_FILE, INTAKE_QUESTIONS, loadProgress, mark, resetProgress, claimedPages, realityCheck, nextStep, siteSignal, recordedPerson,
} from './lib/onboard-state.mjs';
import { buildCandidates } from './explore.mjs';
import { checkStale } from './check-stale.mjs';

const USAGE = cliUsage(`Usage: node scripts/onboard.mjs <command> [--workspace <dir>]

  status [--json]                      where you stopped and what is next (read-only)
  mark intake [--answered a,b,...]     the intake was asked; the questions are ${INTAKE_QUESTIONS.join(', ')}
  mark stage <1-4> [--pages p,q]       a stage's stop point was reached; --pages are the kb/ or roles/ pages it wrote
  mark chunk <role> <n> [--pages p,q]  a chunk of a role's Stage 3 guide is done
  mark finish                          verify, lint and the report are done
  mark site built|later|already        the answer to the site-preview question
  reset [--stage N]                    forget the progress, or start again from stage N

It records dates, step numbers and kb page paths only, never an answer. The file is yours alone (${STATE_FILE}, git-ignored).`);

const STAGE_NAME = { 1: 'map the sources', 2: 'the orientation', 3: 'depth for the role', 4: 'the first task' };

/** Everything status needs, computed from the files: the progress, what no longer holds, the next step. */
export function describeProgress(ws) {
  const p = loadProgress(ws);
  const { roles, firstTask } = recordedPerson(ws);
  if (!p) return { progress: null, roles, firstTask, redo: [], next: { kind: 'intake' }, site: siteSignal(ws), chunksByRole: {} };
  let staleStatus = {};
  try { for (const r of checkStale(ws).results ?? []) staleStatus[r.page] = r.status; } catch { staleStatus = {}; }
  const redo = realityCheck(ws, p, staleStatus);
  const chunksByRole = {};
  if (roles.length) {
    try { for (const c of buildCandidates(ws, roles).guide.chunks) (chunksByRole[c.role] ??= []).push(c.n); } catch { /* no sources yet: no guide chunks */ }
  }
  return { progress: p, roles, firstTask, redo, next: nextStep(p, { roles, firstTask, chunksByRole, redo }), site: siteSignal(ws), chunksByRole };
}

export function renderNext(n) {
  switch (n.kind) {
    case 'intake': return 'the intake';
    case 'stage': return `stage ${n.stage} (${STAGE_NAME[n.stage]})${n.note ? `: ${n.note}` : ''}`;
    case 'chunk': return `stage 3, ${n.role}, chunk ${n.chunk} of its guide`;
    case 'redo': return `redo ${n.role ? `stage 3, ${n.role}, chunk ${n.chunk}` : `stage ${n.stage} (${STAGE_NAME[n.stage]})`}: ${n.pages.join(', ')} ${n.why}`;
    case 'finish': return 'finish (verify, lint, the report)';
    case 'site': return 'the site-preview question';
    default: return 'nothing: onboarding is complete';
  }
}

export function renderStatus(d) {
  const p = d.progress;
  const L = [];
  if (!p) {
    L.push('No onboarding progress is recorded on this clone yet.');
    L.push('Next: the intake (if the knowledge base already has content, /aik-onboard follows "When the knowledge base already has content").');
    return L.join('\n');
  }
  L.push(`/aik-onboard progress (yours, not committed): started ${p.started}, last updated ${p.updated}`);
  L.push(`  Intake    ${p.intake.done ? `asked ${p.intake.done} (${p.intake.answered.join(', ') || 'no questions named'})` : 'not asked yet'}`);
  for (const n of [1, 2, 3, 4]) {
    const s = p.stages[n];
    const extra = n === 3 && Object.keys(p.chunks).length ? `; chunks done: ${Object.entries(p.chunks).map(([r, c]) => `${r} ${Object.keys(c).sort((a, b) => a - b).join(',')}`).join('; ')}` : '';
    if (s || extra) L.push(`  Stage ${n}   ${s ? `stopped ${s.done}${s.pages.length ? `, wrote ${s.pages.join(', ')}` : ''}` : 'in progress'}${extra}`);
  }
  L.push(`  Finish    ${p.finished ? `done ${p.finished}` : 'not yet'}`);
  L.push(`  Site      ${d.site.state}${p.site ? `; asked, answer: ${p.site}` : ''} (${d.site.why})`);
  if (d.roles.length) L.push(`  Roles     ${d.roles.join(' + ')} (from /aik-explore's record)`);
  for (const r of d.redo) L.push(`  No longer true: ${r.page} (${r.why}), written in stage ${r.stage}${r.role ? ` chunk ${r.chunk} for ${r.role}` : ''}`);
  L.push(`Next: ${renderNext(d.next)}`);
  return L.join('\n');
}

function main() {
  let args;
  try {
    args = parseArgs({ options: { workspace: { type: 'string' }, json: { type: 'boolean' }, answered: { type: 'string' }, pages: { type: 'string' }, stage: { type: 'string' }, help: { type: 'boolean' } }, allowPositionals: true, strict: true });
  } catch (e) { console.error(`${e.message}\n\n${USAGE}`); process.exit(1); }
  const v = args.values;
  if (v.help) { console.log(USAGE); return; }
  const [cmd = 'status', ...pos] = args.positionals;
  const ws = resolveWorkspace(v.workspace);
  if (cmd === 'status') {
    if (pos.length) throw new Error(USAGE);
    const d = describeProgress(ws);
    if (v.json) console.log(JSON.stringify({ progress: d.progress, roles: d.roles, first_task: d.firstTask, no_longer_true: d.redo, next: d.next, site: d.site, claimed_pages: d.progress ? claimedPages(d.progress) : [] }, null, 2));
    else console.log(renderStatus(d));
    return;
  }
  if (cmd === 'mark') {
    if (!pos.length) throw new Error(`mark takes a step.\n\n${USAGE}`);
    lockOrExit(ws, `onboard mark ${pos[0]}`);
    const [what, ...rest] = pos;
    mark(ws, what, rest, { answered: v.answered, pages: v.pages });
    console.log(`Recorded ${what}${rest.length ? ` ${rest.join(' ')}` : ''} (${STATE_FILE}, yours, not committed).`);
    return;
  }
  if (cmd === 'reset') {
    if (pos.length) throw new Error(USAGE);
    const from = v.stage === undefined ? undefined : Number(v.stage);
    if (from !== undefined && ![1, 2, 3, 4].includes(from)) throw new Error('--stage is 1, 2, 3 or 4');
    lockOrExit(ws, 'onboard reset');
    resetProgress(ws, { fromStage: from });
    console.log(from === undefined ? 'Onboarding progress forgotten.' : `Onboarding progress kept up to stage ${from - 1}; start again from stage ${from}.`);
    return;
  }
  throw new Error(`unknown command "${cmd}"\n\n${USAGE}`);
}

if (isMain(import.meta.url)) {
  try { main(); } catch (e) { console.error(`error: ${e.message}`); process.exit(1); }
}
