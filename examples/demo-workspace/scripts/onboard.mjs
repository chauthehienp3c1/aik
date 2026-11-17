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
  mark inventory                       inventory and coverage preamble before stage 1 is done
  mark pace staged|continuous          stage-by-stage stops vs run all stages
  mark coverage baseline|latest --file <json>   snapshot from node scripts/coverage.mjs --json
  mark coverage threshold <pct>        completion threshold (default 80)
  mark verify done | skipped --reason "..."     second-agent check outcome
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
    case 'inventory': return 'inventory and coverage before stage 1';
    case 'stage': return `stage ${n.stage} (${STAGE_NAME[n.stage]})${n.note ? `: ${n.note}` : ''}`;
    case 'chunk': return `stage 3, ${n.role}, chunk ${n.chunk} of its guide`;
    case 'redo': return `redo ${n.role ? `stage 3, ${n.role}, chunk ${n.chunk}` : `stage ${n.stage} (${STAGE_NAME[n.stage]})`}: ${n.pages.join(', ')} ${n.why}`;
    case 'finish': return 'finish (verify, lint, the report)';
    case 'site': return 'the site-preview question';
    default: return 'nothing: onboarding is complete';
  }
}

export function formatCoverageDelta(baseline, latest, threshold = 80) {
  if (!baseline && !latest) return null;
  const lines = [];
  const b = baseline ?? latest;
  const l = latest ?? baseline;
  lines.push(`  Coverage  docs ${l.doc_pct}% lines (${l.doc_lines_cited}/${l.doc_lines_total}) vs baseline ${b.doc_pct ?? '—'}%; repos ${l.inventory_pct}% items (${l.inventory_items_cited}/${l.inventory_items_total}) vs baseline ${b.inventory_pct ?? '—'}%`);
  const kinds = [...new Set([...Object.keys(b.high_value_kinds ?? {}), ...Object.keys(l.high_value_kinds ?? {})])].sort();
  if (kinds.length) {
    const parts = kinds.map((k) => {
      const cur = l.high_value_kinds?.[k];
      if (!cur?.total) return null;
      const pct = cur.total ? Math.round((cur.cited / cur.total) * 1000) / 10 : 0;
      return `${k} ${pct}% (${cur.cited}/${cur.total})`;
    }).filter(Boolean);
    if (parts.length) lines.push(`  High-value kinds (cited/total): ${parts.join('; ')}`);
  }
  if (threshold != null) lines.push(`  Threshold  ${threshold}% on each high-value inventory kind only (doc line % and bulk kinds are informational)`);
  return lines.join('\n');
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
  L.push(`  Inventory ${p.inventory?.done ? `done ${p.inventory.done}` : 'not yet'}; coverage baseline ${p.coverage?.baseline ? `recorded ${p.coverage.baseline.recorded}` : 'not recorded'}`);
  for (const n of [1, 2, 3, 4]) {
    const s = p.stages[n];
    const extra = n === 3 && Object.keys(p.chunks).length ? `; chunks done: ${Object.entries(p.chunks).map(([r, c]) => `${r} ${Object.keys(c).sort((a, b) => a - b).join(',')}`).join('; ')}` : '';
    if (s || extra) L.push(`  Stage ${n}   ${s ? `stopped ${s.done}${s.pages.length ? `, wrote ${s.pages.join(', ')}` : ''}` : 'in progress'}${extra}`);
  }
  L.push(`  Finish    ${p.finished ? `done ${p.finished}` : 'not yet'}`);
  L.push(`  Site      ${d.site.state}${p.site ? `; asked, answer: ${p.site}` : ''} (${d.site.why})`);
  if (d.roles.length) L.push(`  Roles     ${d.roles.join(' + ')} (from /aik-explore's record)`);
  if (d.progress?.pace) L.push(`  Pace      ${d.progress.pace}`);
  const covLine = d.progress ? formatCoverageDelta(d.progress.coverage?.baseline, d.progress.coverage?.latest, d.progress.coverage?.threshold) : null;
  if (covLine) L.push(covLine);
  if (d.progress?.verify) L.push(`  Verify    ${d.progress.verify.status}${d.progress.verify.status === 'skipped' ? `: ${d.progress.verify.reason}` : ''} (${d.progress.verify.recorded})`);
  for (const r of d.redo) L.push(`  No longer true: ${r.page} (${r.why}), written in stage ${r.stage}${r.role ? ` chunk ${r.chunk} for ${r.role}` : ''}`);
  L.push(`Next: ${renderNext(d.next)}`);
  return L.join('\n');
}

function main() {
  let args;
  try {
    args = parseArgs({
      options: {
        workspace: { type: 'string' },
        json: { type: 'boolean' },
        answered: { type: 'string' },
        pages: { type: 'string' },
        file: { type: 'string' },
        reason: { type: 'string' },
        stage: { type: 'string' },
        help: { type: 'boolean' },
      },
      allowPositionals: true,
      strict: true,
    });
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
    mark(ws, what, rest, { answered: v.answered, pages: v.pages, file: v.file, reason: v.reason });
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
