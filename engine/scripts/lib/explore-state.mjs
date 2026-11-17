// Where one person is in /aik-explore: their role, the agenda, and which questions are covered, skipped or still open.
//
// This is PER PERSON, so it is not committed: it lives in .aik/explore/ (git-ignored, like .aik/local.yaml), never in kb/.
// Teammates should not see each other's progress, or what each of them did not yet understand, and what a newcomer asked
// is not a statement about the team. What the person LEARNED is in kb/ pages, cited, where everyone can read it; this file
// holds only pointers to those pages. Delete the folder to start over.
//
// The file is small on purpose (a screenful of YAML a person can read) and strict on purpose: every limit below is the
// readability budget the skill states, enforced here so a long agenda or a wall of text is refused rather than written.
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { parse, stringify } from './yaml-lite.mjs';
import { safeJoin, writeFileEnsured, today } from './fs-safe.mjs';

export const EXPLORE_DIR = '.aik/explore';
export const STATE_FILE = `${EXPLORE_DIR}/state.yaml`;
export const DIGEST_FILE = `${EXPLORE_DIR}/digest.md`;
export const STATUSES = ['planned', 'covered', 'unanswered', 'skipped'];
export const MODES = ['guided', 'unattended'];
export const LIMITS = {
  agenda: 10, // questions still to ask, as proposed: what fits on one screen
  ownExtra: 2, // the person's own additions may go this far beyond it
  followUps: 2, // per answered question
  topic: 40,
  ask: 160,
  why: 120,
  basis: 100,
  firstTask: 200,
  digestWords: 350,
};
const HEADER = '# Where you are in /aik-explore. Yours alone: machine-local and git-ignored, never committed. Delete this folder to start over.\n';
const ID_RE = /^q\d{1,3}$/;
const ROLE_RE = /^[a-z][a-z0-9-]{0,40}$/;

const oneLine = (v, what, max) => {
  const t = String(v ?? '').replace(/\s+/g, ' ').trim();
  if (!t) throw new Error(`${what} is required`);
  if (/[\u0000-\u001f\u007f]/.test(t)) throw new Error(`${what} has control characters`);
  if (t.length > max) throw new Error(`${what} is ${t.length} characters; the limit is ${max}, so the agenda stays readable on one screen. Say it shorter.`);
  return t;
};

export const emptyState = () => ({ version: 1, role: null, roles: [], mode: 'guided', started: today(), updated: today(), questions: [] });

/** The state, or null when the person has not started. Throws with a one-line reason when the file is not valid. */
export function loadExplore(ws) {
  const file = path.join(ws, STATE_FILE);
  if (!fs.existsSync(file)) return null;
  let raw;
  try { raw = parse(fs.readFileSync(file, 'utf8'), { numbers: false }); } catch (e) { throw new Error(`${STATE_FILE}: ${e.message}`); }
  const s = { ...emptyState(), ...(raw ?? {}) };
  // a file written by an earlier engine holds one `role`; `roles` is the whole list and `role` its first (the main one)
  if (!Array.isArray(s.roles)) s.roles = [];
  if (s.role !== null && !s.roles.length) s.roles = [s.role];
  if (s.roles.length) s.role = s.roles[0];
  validateState(s);
  return s;
}

/** loadExplore for callers that only want to know (status): a file that cannot be read counts as "not started". */
export function loadExploreQuietly(ws) {
  try { return loadExplore(ws); } catch { return null; }
}

export function validateState(s) {
  if (s.role !== null && !ROLE_RE.test(String(s.role))) throw new Error(`${STATE_FILE}: role "${s.role}" is not a role id (lowercase letters, digits, hyphens)`);
  for (const r of s.roles ?? []) if (!ROLE_RE.test(String(r))) throw new Error(`${STATE_FILE}: role "${r}" is not a role id (lowercase letters, digits, hyphens)`);
  if (!MODES.includes(s.mode)) throw new Error(`${STATE_FILE}: mode must be guided or unattended`);
  if (!Array.isArray(s.questions)) throw new Error(`${STATE_FILE}: questions must be a list`);
  const seen = new Set();
  for (const q of s.questions) {
    if (!q || !ID_RE.test(String(q.id))) throw new Error(`${STATE_FILE}: a question has no valid id (q1, q2, ...)`);
    if (seen.has(q.id)) throw new Error(`${STATE_FILE}: duplicate question id ${q.id}`);
    seen.add(q.id);
    if (!STATUSES.includes(q.status)) throw new Error(`${STATE_FILE}: ${q.id} has status "${q.status}" (planned, covered, unanswered or skipped)`);
    if (!q.ask || !q.topic || !q.basis) throw new Error(`${STATE_FILE}: ${q.id} needs topic, ask and basis`);
    if (q.status === 'covered' && !q.page) throw new Error(`${STATE_FILE}: ${q.id} is covered but names no page`);
  }
  for (const q of s.questions) if (q.from && !seen.has(q.from)) throw new Error(`${STATE_FILE}: ${q.id} follows up ${q.from}, which is not in the list`);
}

export function summarize(s) {
  const n = (st) => s.questions.filter((q) => q.status === st).length;
  return { role: s.role, roles: s.roles?.length ? s.roles : s.role ? [s.role] : [], mode: s.mode, total: s.questions.length, planned: n('planned'), covered: n('covered'), unanswered: n('unanswered'), skipped: n('skipped'), updated: s.updated };
}

/** The next question to ask: the first planned one, in agenda order. */
export const nextQuestion = (s) => s.questions.find((q) => q.status === 'planned') ?? null;

// ---- keeping the file out of git ----------------------------------------------------------------------------------

const gitIn = (ws, args) => spawnSync('git', ['-c', 'core.fsmonitor=false', '-C', ws, ...args], { encoding: 'utf8' });

/**
 * New workspaces list .aik/explore/ in .gitignore. A workspace made before 0.7.0 does not, and `aik upgrade` leaves .gitignore
 * to the team, so before the first write this checks whether git would ignore the file and, if not, asks THIS clone to ignore it
 * (.git/info/exclude: local to the clone, never committed). It will not write a progress file that git would offer for commit.
 * Not a git repository (init --no-git): nothing to guard. Returns a note to show, or null.
 */
export function ensureIgnored(ws) {
  const probe = gitIn(ws, ['check-ignore', '-q', '--', STATE_FILE]);
  if (probe.error || probe.status === 0) return null;
  if (probe.status !== 1) {
    const inside = gitIn(ws, ['rev-parse', '--is-inside-work-tree']);
    if (inside.error || inside.status !== 0) return null; // not a repository, so nothing can be committed
    throw new Error(`could not tell whether git ignores ${EXPLORE_DIR}/; add the line ${EXPLORE_DIR}/ to .gitignore and run again`);
  }
  const exclude = gitIn(ws, ['rev-parse', '--git-path', 'info/exclude']).stdout.trim();
  const prefix = gitIn(ws, ['rev-parse', '--show-prefix']).stdout.trim();
  if (!exclude) throw new Error(`git does not ignore ${EXPLORE_DIR}/ and its exclude file could not be found; add ${EXPLORE_DIR}/ to .gitignore and run again`);
  const file = path.resolve(ws, exclude);
  const line = `/${prefix}${EXPLORE_DIR}/`;
  const have = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '';
  if (!have.split('\n').includes(line)) writeFileEnsured(file, `${have.replace(/\n*$/, have ? '\n' : '')}# aik explore progress is per person (added by aik)\n${line}\n`);
  if (gitIn(ws, ['check-ignore', '-q', '--', STATE_FILE]).status !== 0) throw new Error(`git still does not ignore ${EXPLORE_DIR}/ (a tracked file there?); add it to .gitignore and run again`);
  return `note: your .gitignore does not list ${EXPLORE_DIR}/, so this clone now ignores it (.git/info/exclude). To do it for everyone, add the line ${EXPLORE_DIR}/ to .gitignore.`;
}

export function saveExplore(ws, s) {
  validateState(s);
  const note = ensureIgnored(ws);
  s.updated = today();
  const out = { version: 1, role: s.role, ...(s.roles?.length > 1 ? { roles: s.roles } : {}), ...(s.first_task ? { first_task: s.first_task } : {}), mode: s.mode, started: s.started, updated: s.updated, questions: s.questions.map(cleanQuestion) };
  writeFileEnsured(safeJoin(ws, STATE_FILE), HEADER + stringify(out));
  return note;
}

const cleanQuestion = (q) => ({
  id: q.id, topic: q.topic, ask: q.ask, why: q.why, basis: q.basis, status: q.status,
  ...(q.page ? { page: q.page } : {}), ...(q.from ? { from: q.from } : {}), ...(q.own ? { own: true } : {}),
});

// ---- changes -----------------------------------------------------------------------------------------------------

/** One role id or several (a person can be a developer and a solution designer): the list is kept in order, once each, and the first is the main one. */
export function setRole(s, role, firstTask) {
  const list = [...new Set([role].flat().map(String))];
  if (!list.length) throw new Error('give at least one role id');
  for (const r of list) if (!ROLE_RE.test(r)) throw new Error(`"${r}" is not a role id: lowercase letters, digits and hyphens (for example solution-designer)`);
  s.role = list[0];
  s.roles = list;
  if (firstTask !== undefined) {
    const ft = oneLine(firstTask, 'the first task', LIMITS.firstTask);
    s.first_task = /^(none|n\/a|na|—|--|-)$/i.test(ft.trim()) ? undefined : ft;
  }
}

export function setMode(s, mode) {
  if (!MODES.includes(mode)) throw new Error('mode is guided or unattended');
  s.mode = mode;
}

/** Add a question. `check` carries what only the workspace can say: that the basis names things that exist. */
export function addQuestion(s, { topic, ask, why, basis, from, own = false }, check = () => {}) {
  topic = oneLine(topic, 'topic', LIMITS.topic);
  ask = oneLine(ask, 'the question', LIMITS.ask);
  why = oneLine(why, 'why, in one line (what this role gains from the answer)', LIMITS.why);
  basis = oneLine(basis, 'the basis (what in this team\'s material the question comes from: a finding, a placeholder page, a commit, a pull request, the first task, the role guide)', LIMITS.basis);
  if (!ask.endsWith('?')) throw new Error('a question ends with a question mark: the role-play asks, it does not state');
  if (from !== undefined) {
    const parent = s.questions.find((q) => q.id === from);
    if (!parent) throw new Error(`there is no question ${from} to follow up`);
    if (s.questions.filter((q) => q.from === from).length >= LIMITS.followUps) throw new Error(`${from} already has ${LIMITS.followUps} follow-ups; more would grow the agenda faster than anyone reads it. Keep the best two.`);
  } else {
    const planned = s.questions.filter((q) => q.status === 'planned' && !q.from).length;
    const cap = LIMITS.agenda + (own ? LIMITS.ownExtra : 0);
    if (planned >= cap) throw new Error(`${planned} questions are already waiting; ${LIMITS.agenda} is what fits on a screen${own ? ` (${LIMITS.ownExtra} more of the person's own are allowed)` : ''}. Skip or finish some first.`);
  }
  check(basis);
  if (s.questions.some((q) => q.status === 'planned' && q.ask.toLowerCase() === ask.toLowerCase())) throw new Error('that question is already on the agenda');
  const id = `q${Math.max(0, ...s.questions.map((q) => Number(q.id.slice(1)))) + 1}`;
  const q = { id, topic, ask, why, basis, status: 'planned', ...(from ? { from } : {}), ...(own ? { own: true } : {}) };
  // a follow-up is asked right after the question it follows
  if (from) {
    let at = s.questions.findIndex((x) => x.id === from);
    while (s.questions[at + 1]?.from === from) at++;
    s.questions.splice(at + 1, 0, q);
  } else s.questions.push(q);
  return q;
}

export function moveQuestion(s, id, position) {
  const at = s.questions.findIndex((q) => q.id === id);
  if (at < 0) throw new Error(`no question ${id}`);
  const to = Number(position);
  if (!Number.isInteger(to) || to < 1 || to > s.questions.length) throw new Error(`position is 1 to ${s.questions.length}`);
  const [q] = s.questions.splice(at, 1);
  s.questions.splice(to - 1, 0, q);
}

export function markQuestion(s, id, status, { page } = {}) {
  const q = s.questions.find((x) => x.id === id);
  if (!q) throw new Error(`no question ${id}`);
  if (!STATUSES.includes(status)) throw new Error(`status is one of ${STATUSES.join(', ')}`);
  if (status === 'covered' && !page) throw new Error('covered needs --page: the kb page where the answer now lives (the progress file holds a pointer, never the answer)');
  q.status = status;
  if (status === 'planned' || status === 'skipped') delete q.page;
  else if (page) q.page = page;
  return q;
}
