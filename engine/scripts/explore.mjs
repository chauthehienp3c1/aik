#!/usr/bin/env node
// The mechanical half of /aik-explore: remember where one person is, and list what is worth asking about.
// It reads files and keeps a small progress file. It never writes a kb/ page, never answers a question and runs no model:
// choosing and phrasing questions, and answering them from the sources, is the skill's work (and is checked there).
//
//   node scripts/explore.mjs status                        where you are (role, agenda, covered / skipped / still open)
//   node scripts/explore.mjs role <role> [<role> ...] [--first-task "..."]   record the role or roles (/aik-onboard does this, so you are not asked twice)
//   node scripts/explore.mjs mode guided|unattended
//   node scripts/explore.mjs candidates [--role <role>]    material to draw questions from: gaps, findings, recent activity
//   node scripts/explore.mjs add --topic T --ask "...?" --why "..." --basis "..." [--from q3] [--own]
//   node scripts/explore.mjs move <id> <position>
//   node scripts/explore.mjs mark <id> covered --page kb/x.md (or findings/F-0004.md) | unanswered | skipped | planned
//   node scripts/explore.mjs check                         validate the progress file and the digest's length
//   node scripts/explore.mjs reset                         clear the agenda (keeps role and first task)
import fs from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { loadConfig, loadManifest, resolveWorkspace } from './lib/workspace.mjs';
import { listPages, isPlaceholder } from './lib/kb.mjs';
import { listFindings, stateOf } from './lib/findings.mjs';
import { safeJoin, isMain, walk } from './lib/fs-safe.mjs';
import { cliUsage, hint } from './lib/cli-hint.mjs';
import { lockOrExit } from './lib/workspace-lock.mjs';
import {
  STATE_FILE, DIGEST_FILE, LIMITS, STATUSES, emptyState, loadExplore, saveExplore, summarize, nextQuestion,
  setRole, setMode, addQuestion, moveQuestion, markQuestion,
} from './lib/explore-state.mjs';

const USAGE = cliUsage(`Usage:
  node scripts/explore.mjs status
  node scripts/explore.mjs role <role> [<role> ...] [--first-task "one line"]   one or several roles; the first is the main one
  node scripts/explore.mjs mode guided|unattended
  node scripts/explore.mjs candidates [--role <role>[,<role>...]] [--json]
  node scripts/explore.mjs add --topic <T> --ask "<a question?>" --why "<one line>" --basis "<what in this team's material>" [--from <id>] [--own]
  node scripts/explore.mjs move <id> <position>
  node scripts/explore.mjs mark <id> covered --page kb/<page>.md (or findings/F-<nnnn>.md) | unanswered | skipped | planned
  node scripts/explore.mjs check
  node scripts/explore.mjs reset

Progress is yours alone: .aik/explore/ is git-ignored. It holds pointers to kb/ pages, never answers.
Budgets it enforces: at most ${LIMITS.agenda} questions waiting (${LIMITS.ownExtra} more of your own), ${LIMITS.followUps} follow-ups per question, a question under ${LIMITS.ask} characters,
a digest under ${LIMITS.digestWords} words. Exit status: 0 ok, 1 error or refused, 2 (check) a budget is exceeded.`);

const GUIDE = '.aik/skills/onboard/role-guides.md';
const GUIDE_HEADING = { developer: 'Developer', 'tech-lead': 'Tech lead', 'ba-product': 'BA or product', 'product-owner': 'Product owner', designer: 'Designer', qa: 'QA', 'solution-designer': 'Solution designer', 'engineering-manager': 'Engineering manager', stakeholder: 'Stakeholder' };
const clip = (s, n) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);
const words = (t) => t.trim().split(/\s+/).filter(Boolean).length;

const normalizedFile = (s) => s.normalized ?? `sources/normalized/${s.id}.md`;
const readLines = (ws, rel) => { try { return fs.readFileSync(safeJoin(ws, rel), 'utf8').split('\n'); } catch { return null; } };

/** The numbered chunks of this role's guide, each with the kb pages it says the finding belongs on, and what those pages are now. */
function guideChunks(ws, role, pages) {
  const heading = GUIDE_HEADING[role];
  const lines = heading ? readLines(ws, GUIDE) : null;
  if (!lines) return [];
  const start = lines.findIndex((l) => l.startsWith('## ') && l.slice(3).toLowerCase().startsWith(heading.toLowerCase()));
  if (start < 0) return [];
  let end = lines.findIndex((l, i) => i > start && l.startsWith('## '));
  if (end < 0) end = lines.length;
  const chunks = [];
  for (const l of lines.slice(start + 1, end)) {
    const m = /^(\d+)\. \*\*(.+?)\*\*/.exec(l);
    if (m) chunks.push({ n: Number(m[1]), title: m[2].replace(/:$/, ''), text: l });
    else if (chunks.length) chunks[chunks.length - 1].text += `\n${l}`;
  }
  return chunks.map((c) => ({
    n: c.n,
    title: c.title,
    pages: [...new Set(c.text.match(/kb\/[A-Za-z0-9_./<>-]+\.md/g) ?? [])].map((p) => {
      if (p.includes('<')) return { path: p, state: 'a page to create' };
      const abs = path.join(ws, p);
      if (!fs.existsSync(abs)) return { path: p, state: 'does not exist yet' };
      const page = pages.find((x) => x.rel === p);
      return { path: p, state: page && isPlaceholder(page) ? 'still a placeholder' : 'written' };
    }),
  }));
}

function recentActivity(ws, manifest) {
  const out = [];
  const meetings = manifest.sources.filter((s) => s.type === 'transcript').sort((a, b) => String(b.modified ?? b.fetched).localeCompare(String(a.modified ?? a.fetched))).slice(0, 3);
  for (const s of meetings) out.push({ source: s.id, kind: 'meeting', line: null, text: `held ${s.modified ?? s.fetched} (read it with: ${'node scripts/cite.mjs show ' + s.id}; what was said is quoted, not stated as fact)` });
  for (const s of manifest.sources) {
    const rel = normalizedFile(s);
    const lines = readLines(ws, rel);
    if (!lines) continue;
    if (s.type === 'repo') {
      const take = (heading, kind, max) => {
        const at = lines.findIndex((l) => l.startsWith(heading));
        if (at < 0) return;
        let n = 0;
        for (let i = at + 1; i < lines.length && n < max; i++) {
          if (lines[i].startsWith('#')) break;
          if (lines[i].startsWith('- ')) { out.push({ source: s.id, kind, line: i + 1, text: clip(lines[i].slice(2), 140) }); n++; }
        }
      };
      take('## Recent commits', 'commit', 8);
      take('## Most-changed files', 'file', 5);
    } else if (s.type === 'github-pr') {
      let n = 0;
      lines.forEach((l, i) => { if (n < 6 && /^## #\d+ /.test(l)) { out.push({ source: s.id, kind: 'pull request', line: i + 1, text: clip(l.slice(3), 140) }); n++; } });
    }
  }
  return out;
}

function openQuestionRows(ws) {
  const lines = readLines(ws, 'kb/open-questions.md') ?? [];
  return lines.map((l) => /^\|\s*(\d+)\s*\|\s*(.+?)\s*\|/.exec(l)).filter(Boolean).map((m) => ({ n: Number(m[1]), text: clip(m[2].replace(/\s*\[\^\d+\]/g, ''), 110) }));
}

/** Everything the skill may draw questions from, counted from files. A list to choose from, not an agenda. */
export function buildCandidates(ws, roleOrRoles) {
  const roles = [...new Set([roleOrRoles].flat())];
  const role = roles[0];
  const manifest = loadManifest(ws);
  const pages = listPages(ws);
  // each role's own section of the guide; a page two roles need appears once, with every role that needs it
  const guide = roles.flatMap((r) => guideChunks(ws, r, pages).map((c) => ({ ...c, role: r })));
  const guideTargets = new Set(guide.flatMap((c) => c.pages.map((p) => p.path)));
  const placeholders = pages.filter((p) => !p.error && p.data && isPlaceholder(p)).map((p) => ({
    path: p.rel,
    title: p.data.title ?? p.rel,
    forRole: guideTargets.has(p.rel) || roles.some((r) => (p.data.roles ?? []).includes(r)) || (p.data.roles ?? []).includes('all'),
    inGuide: guideTargets.has(p.rel),
  })).sort((a, b) => Number(b.inGuide) - Number(a.inGuide) || Number(b.forRole) - Number(a.forRole) || a.path.localeCompare(b.path));
  const findings = listFindings(ws).filter((f) => f.data && f.named && stateOf(f) !== 'decided').map((f) => ({ id: f.data.id, title: f.data.title, affects: f.data.affects ?? [] }));
  const orientation = pages.find((p) => p.rel === 'kb/orientation.md');
  return {
    role,
    roles,
    sources: manifest.sources.map((s) => ({ id: s.id, type: s.type, trust: s.trust })),
    orientation: orientation && !isPlaceholder(orientation) ? 'written' : 'not written',
    readingPath: fs.existsSync(path.join(ws, 'roles', `${role}.md`)) ? `roles/${role}.md` : null,
    readingPaths: Object.fromEntries(roles.map((r) => [r, fs.existsSync(path.join(ws, 'roles', `${r}.md`)) ? `roles/${r}.md` : null])),
    guide: { file: guide.length ? GUIDE : null, chunks: guide },
    placeholders,
    findings,
    recent: recentActivity(ws, manifest),
    alreadyOpen: openQuestionRows(ws),
  };
}

function renderCandidates(c, state) {
  const L = [];
  const more = (arr, n) => (arr.length > n ? [`  (+${arr.length - n} more)`] : []);
  const many = c.roles.length > 1;
  L.push(`Material to draw questions from, for ${many ? `a person who is ${c.roles.join(' + ')}` : `a ${c.role}`} (a list to choose from, not an agenda; ten questions at most come out of it).`);
  const paths = c.roles.filter((r) => c.readingPaths[r]).map((r) => c.readingPaths[r]);
  const missing = c.roles.filter((r) => !c.readingPaths[r]);
  L.push(`Sources: ${c.sources.length} (${[...new Set(c.sources.map((s) => s.type))].join(', ')}). Orientation page: ${c.orientation}.${paths.length ? ` Reading path${paths.length > 1 ? 's' : ''}: ${paths.join(', ')}.` : ''}${missing.length ? ` No reading path for ${missing.join(', ')} yet.` : ''}`);
  if (state?.first_task) L.push(`First task, in the person's words: ${state.first_task}`);
  L.push('', `1. What ${many ? 'these roles need' : 'this role needs'}, from ${many ? 'their guides' : 'its guide'} (${c.guide.file ?? 'no guide for this role: ask what decisions the person must make in their first month'})`);
  for (const ch of c.guide.chunks) L.push(`   ${many ? `${ch.role}: ` : ''}${ch.n}. ${ch.title}${ch.pages.length ? ` -> ${ch.pages.map((p) => `${p.path} (${p.state})`).join(', ')}` : ''}`);
  L.push('', `2. Pages that are still placeholders (nothing is written down about them): ${c.placeholders.length}`);
  for (const p of c.placeholders.slice(0, 10)) L.push(`   ${p.path}${p.inGuide ? '  [in your guide]' : p.forRole ? '  [meant for your role]' : ''}`);
  L.push(...more(c.placeholders, 10));
  L.push('', `3. Open findings, where two sources disagree and nobody has decided: ${c.findings.length}`);
  for (const f of c.findings.slice(0, 12)) L.push(`   ${f.id}  ${clip(f.title, 100)}${f.affects.length ? `  (${f.affects.slice(0, 2).join(', ')})` : ''}`);
  L.push(...more(c.findings, 12));
  L.push('', `4. Recent activity in the registered sources (source, and the line of its normalized file to cite from)`);
  if (!c.recent.length) L.push('   none found: no repo snapshot or pull-request source lists any');
  for (const r of c.recent) L.push(`   ${r.source}${r.line ? ` L${r.line}` : ''} ${r.kind}: ${r.text}`);
  L.push('', `5. Already on kb/open-questions.md (known gaps: do not file them again; if one matters to this role, say it is open and who to ask): ${c.alreadyOpen.length}`);
  for (const q of c.alreadyOpen.slice(0, 10)) L.push(`   #${q.n} ${q.text}`);
  L.push(...more(c.alreadyOpen, 10));
  if (state?.questions.length) { const s = summarize(state); L.push('', `Already in your progress: ${s.covered} covered, ${s.unanswered} not answered by the sources, ${s.skipped} skipped, ${s.planned} still to ask. Do not propose these again.`); }
  return L.join('\n');
}

/** A basis may only name things that exist in this workspace: it is the proof a question came from this team's material. */
function basisChecker(ws) {
  return (basis) => {
    for (const id of basis.match(/\bF-\d{4,}\b/g) ?? []) if (!fs.existsSync(path.join(ws, 'findings', `${id}.md`))) throw new Error(`basis names ${id}, but there is no such finding (node scripts/findings.mjs list)`);
    for (const p of basis.match(/\bkb\/[A-Za-z0-9_./-]+\.md\b/g) ?? []) if (!fs.existsSync(path.join(ws, p))) throw new Error(`basis names ${p}, which does not exist`);
    // a bare "#3" may be a row of open-questions.md; it is a pull request only where the basis says so ("PR #77", "pull request #77")
    const tokens = [...(basis.match(/\b(?=[0-9a-f]*\d)[0-9a-f]{7,40}\b/g) ?? []), ...[...basis.matchAll(/\b(?:PRs?|pull requests?)\s*(#\d+)\b/gi)].map((m) => m[1])];
    if (tokens.length) {
      const dir = path.join(ws, 'sources', 'normalized');
      const text = walk(dir).filter((f) => f.endsWith('.md')).map((f) => fs.readFileSync(path.join(dir, f), 'utf8')).join('\n');
      for (const t of tokens) if (!text.includes(t)) throw new Error(`basis names ${t}, which no registered source mentions: a commit or pull request is cited from a source, never from memory`);
    }
  };
}

const markOf = { planned: 'to ask   ', covered: 'covered  ', unanswered: 'not in the sources', skipped: 'skipped  ' };

function renderStatus(s, cmd = 'explore') {
  const sm = summarize(s);
  const L = [];
  L.push(`/aik-explore progress (yours, not committed): ${s.roles?.length > 1 ? `roles ${s.roles.join(' + ')}` : s.role ? `role ${s.role}` : 'no role recorded yet'}, ${s.mode}`);
  if (s.first_task) L.push(`  First task: ${s.first_task}`);
  if (!sm.total) { L.push('  No agenda yet.'); return L.join('\n'); }
  L.push(`  ${sm.total} questions: ${sm.covered} covered, ${sm.unanswered} the sources do not answer, ${sm.skipped} skipped, ${sm.planned} still to ask`);
  for (const q of s.questions) L.push(`  ${q.id.padEnd(4)}${markOf[q.status].padEnd(18)} ${q.from ? '  ↳ ' : ''}[${q.topic}] ${clip(q.ask, 90)}${q.page ? `  -> ${q.page}` : ''}`);
  const nx = nextQuestion(s);
  L.push(nx ? `  Next: ${nx.id} - ${nx.ask}` : '  Nothing left to ask in this agenda.');
  return L.join('\n');
}

function main() {
  let args;
  try {
    args = parseArgs({
      options: { workspace: { type: 'string' }, role: { type: 'string' }, 'first-task': { type: 'string' }, topic: { type: 'string' }, ask: { type: 'string' }, why: { type: 'string' }, basis: { type: 'string' }, from: { type: 'string' }, page: { type: 'string' }, own: { type: 'boolean' }, json: { type: 'boolean' }, help: { type: 'boolean' } },
      allowPositionals: true, strict: true,
    });
  } catch (e) { console.error(`${e.message}\n\n${USAGE}`); process.exit(1); }
  const v = args.values;
  if (v.help) { console.log(USAGE); return; }
  const [cmd = 'status', ...pos] = args.positionals;
  const ws = resolveWorkspace(v.workspace);
  if (['role', 'mode', 'add', 'move', 'mark', 'reset'].includes(cmd)) lockOrExit(ws, `explore ${cmd}`);
  const state = loadExplore(ws) ?? emptyState();
  const save = () => { const note = saveExplore(ws, state); if (note) console.error(note); };
  const needSources = (what) => { if (loadManifest(ws).sources.length === 0) throw new Error(`no sources are registered, so there is nothing about this team to ${what}. Bring material in first: ${hint('ingest', 'folder')}`); };

  switch (cmd) {
    case 'status': {
      if (v.json) console.log(JSON.stringify({ ...state, summary: summarize(state) }, null, 2)); else console.log(renderStatus(state));
      return;
    }
    case 'role': {
      if (pos.length < 1) throw new Error('role takes one or more role ids (the first is the main one)');
      setRole(state, pos, v['first-task']);
      const known = loadConfig(ws, { check: false }).roles ?? [];
      save();
      console.log(`Recorded ${state.roles.length > 1 ? `roles ${state.roles.join(' + ')}` : `role ${state.role}`}${v['first-task'] ? ' and your first task' : ''} for /aik-explore (kept on this machine only).`);
      for (const r of state.roles) if (!known.includes(r)) console.log(`note: ${r} is not in roles: of aik.config.yaml; /aik-onboard adds a new role there and creates roles/${r}.md.`);
      return;
    }
    case 'mode': {
      if (pos.length !== 1) throw new Error('mode takes guided or unattended');
      setMode(state, pos[0]);
      save();
      console.log(`Mode: ${pos[0]}.`);
      return;
    }
    case 'candidates': {
      needSources('ask about');
      const roles = v.role ? v.role.split(',').map((r) => r.trim()).filter(Boolean) : state.roles;
      if (!roles.length) throw new Error(`no role recorded. Ask the person, then: ${hint('explore', 'role <role> [<role> ...]')}`);
      const c = buildCandidates(ws, roles);
      console.log(v.json ? JSON.stringify(c, null, 2) : renderCandidates(c, state));
      return;
    }
    case 'add': {
      needSources('ask about');
      const q = addQuestion(state, { topic: v.topic, ask: v.ask, why: v.why, basis: v.basis, from: v.from, own: v.own }, basisChecker(ws));
      save();
      console.log(`Added ${q.id} [${q.topic}]${q.from ? ` (follows ${q.from})` : ''}${q.own ? ' (your own)' : ''}. ${state.questions.filter((x) => x.status === 'planned' && !x.from).length} waiting.`);
      return;
    }
    case 'move': {
      if (pos.length !== 2) throw new Error('move takes <id> <position>');
      moveQuestion(state, pos[0], pos[1]);
      save();
      console.log(renderStatus(state));
      return;
    }
    case 'mark': {
      if (pos.length !== 2) throw new Error(`mark takes <id> and one of ${STATUSES.join(', ')}`);
      let page;
      if (v.page) {
        page = v.page.replace(/\\/g, '/');
        if (!/^(kb\/[A-Za-z0-9_./-]+|findings\/F-\d{4,})\.md$/.test(page) || page.includes('..')) throw new Error('--page is a page under kb/ (kb/system/map.md) or a finding (findings/F-0004.md)');
        if (!fs.existsSync(safeJoin(ws, page))) throw new Error(`${page} does not exist: write the page (cited) before marking the question covered`);
      }
      const q = markQuestion(state, pos[0], pos[1], { page });
      save();
      const sm = summarize(state);
      console.log(`${q.id} ${q.status}${q.page ? ` -> ${q.page}` : ''}. ${sm.covered} covered, ${sm.unanswered} not answered by the sources, ${sm.skipped} skipped, ${sm.planned} still to ask.`);
      return;
    }
    case 'check': {
      let bad = 0;
      for (const q of state.questions) if (q.page && !fs.existsSync(path.join(ws, q.page))) { console.log(`${q.id}: ${q.page} no longer exists (renamed or removed); the answer needs a new home`); bad++; }
      const digest = path.join(ws, DIGEST_FILE);
      if (fs.existsSync(digest)) {
        const n = words(fs.readFileSync(digest, 'utf8'));
        if (n > LIMITS.digestWords) { console.log(`${DIGEST_FILE}: ${n} words; the budget is ${LIMITS.digestWords}, the length someone reads in a few minutes. Cut it, link to the pages for depth.`); process.exit(2); }
        console.log(`${DIGEST_FILE}: ${n} words (budget ${LIMITS.digestWords}).`);
      } else console.log('No digest saved yet.');
      console.log(`${STATE_FILE}: ${fs.existsSync(path.join(ws, STATE_FILE)) ? 'valid' : 'not started'}, ${summarize(state).total} questions.`);
      process.exit(bad ? 2 : 0);
      return;
    }
    case 'reset': {
      state.questions = [];
      save();
      console.log('Agenda cleared. Your role and first task are kept.');
      return;
    }
    default:
      throw new Error(`unknown command "${cmd}"\n\n${USAGE}`);
  }
}

if (isMain(import.meta.url)) {
  try { main(); } catch (e) { console.error(`error: ${e.message}`); process.exit(1); }
}
