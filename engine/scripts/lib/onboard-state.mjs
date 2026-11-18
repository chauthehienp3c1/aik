// Where one person is in /aik-onboard, so a second session continues exactly there: the intake, the stage reached (1-4), the Stage 3 topics
// done, whether it was finished, and whether the site-preview question was answered. Per person and per clone: git-ignored,
// like the /aik-explore progress file next to it (lib/explore-state.mjs), whose recorded persona and first task are READ here, not stored twice.
// A progress file written by an engine that tracked Stage 3 per role and guide chunk (`chunks`) is still read: its pages still count for the reality check.
// It holds names, numbers, dates and kb page paths only: never an answer, never a quote.
import fs from 'node:fs';
import path from 'node:path';
import { safeJoin, writeFileEnsured, today } from './fs-safe.mjs';
import { listPages, isPlaceholder } from './kb.mjs';
import { loadConfig } from './workspace.mjs';
import { loadExploreQuietly } from './explore-state.mjs';
import { ensureLocallyIgnored } from './workspace-lock.mjs';
import { HIGH_VALUE_INVENTORY_KINDS } from './high-value-kinds.mjs';

export { HIGH_VALUE_INVENTORY_KINDS };
export const ONBOARD_DIR = '.aik/onboard';
export const STATE_FILE = `${ONBOARD_DIR}/progress.json`;
export const INTAKE_QUESTIONS = ['role', 'background', 'first-task', 'time', 'repos', 'outside-sources'];
export const STAGES = [1, 2, 3, 4];
export const SITE_ANSWERS = ['built', 'later', 'already'];
const ROLE_RE = /^[a-z0-9][a-z0-9-]{0,40}$/; // legacy `chunks` keys only
const TOPIC_MAX = 80;
const PAGE_RE = /^(kb|roles)\/[A-Za-z0-9_./-]+\.md$/;

/** Shrink a coverage.mjs --json report for progress storage. */
export function summarizeCoverageReport(report) {
  if (!report?.total) return null;
  const t = report.total;
  const high = {};
  for (const s of report.sources ?? []) {
    if (s.type !== 'repo' || !s.by_kind) continue;
    for (const k of HIGH_VALUE_INVENTORY_KINDS) {
      const tot = s.by_kind[k] ?? 0;
      if (!tot) continue;
      high[k] ??= { cited: 0, total: 0 };
      high[k].total += tot;
      high[k].cited += s.cited_by_kind?.[k] ?? 0;
    }
  }
  return {
    doc_pct: t.doc_pct ?? 0,
    inventory_pct: t.inventory_pct ?? 0,
    doc_lines_cited: t.doc_lines_cited ?? 0,
    doc_lines_total: t.doc_lines_total ?? 0,
    inventory_items_cited: t.inventory_items_cited ?? 0,
    inventory_items_total: t.inventory_items_total ?? 0,
    high_value_kinds: t.high_value_kinds ?? high,
  };
}

export const emptyProgress = () => ({
  version: 1,
  started: today(),
  updated: today(),
  intake: { done: null, answered: [] },
  stages: {},
  topics: {},
  chunks: {},
  finished: null,
  site: null,
  pace: null,
  coverage: { threshold: 80, baseline: null, latest: null },
  inventory: { done: null },
  verify: null,
});

/** The progress, or null when the person has not started. Throws with one line when the file is not valid. */
export function loadProgress(ws) {
  const file = path.join(ws, STATE_FILE);
  if (!fs.existsSync(file)) return null;
  let raw;
  try { raw = JSON.parse(fs.readFileSync(file, 'utf8')); } catch (e) { throw new Error(`${STATE_FILE}: ${e.message}`); }
  const base = emptyProgress();
  const p = {
    ...base,
    ...raw,
    topics: raw.topics ?? {},
    chunks: raw.chunks ?? {},
    intake: { ...base.intake, ...(raw.intake ?? {}) },
    coverage: { ...base.coverage, ...(raw.coverage ?? {}) },
    inventory: { ...base.inventory, ...(raw.inventory ?? {}) },
    verify: raw.verify ?? null,
    pace: raw.pace ?? null,
  };
  validateProgress(p);
  return p;
}

export function validateProgress(p) {
  if (p.version !== 1) throw new Error(`${STATE_FILE}: version must be 1`);
  for (const q of p.intake.answered) if (!INTAKE_QUESTIONS.includes(q)) throw new Error(`${STATE_FILE}: unknown intake question "${q}"`);
  for (const [n, s] of Object.entries(p.stages)) {
    if (!STAGES.includes(Number(n))) throw new Error(`${STATE_FILE}: stage ${n} is not 1 to 4`);
    for (const pg of s.pages ?? []) if (!PAGE_RE.test(pg) || pg.includes('..')) throw new Error(`${STATE_FILE}: "${pg}" is not a kb or roles page`);
  }
  for (const [topic, t] of Object.entries(p.topics ?? {})) {
    if (!topic.trim() || topic.length > TOPIC_MAX || /[\u0000-\u001f\u007f]/.test(topic)) throw new Error(`${STATE_FILE}: topic "${topic}" is not a one-line name of at most ${TOPIC_MAX} characters`);
    for (const pg of t.pages ?? []) if (!PAGE_RE.test(pg) || pg.includes('..')) throw new Error(`${STATE_FILE}: "${pg}" is not a kb or roles page`);
  }
  for (const [role, chunks] of Object.entries(p.chunks ?? {})) {
    if (!ROLE_RE.test(role)) throw new Error(`${STATE_FILE}: "${role}" is not a role id`);
    for (const [n, c] of Object.entries(chunks)) {
      if (!/^\d{1,2}$/.test(n)) throw new Error(`${STATE_FILE}: chunk "${n}" is not a number`);
      for (const pg of c.pages ?? []) if (!PAGE_RE.test(pg) || pg.includes('..')) throw new Error(`${STATE_FILE}: "${pg}" is not a kb or roles page`);
    }
  }
  if (p.site !== null && !SITE_ANSWERS.includes(p.site)) throw new Error(`${STATE_FILE}: site must be one of ${SITE_ANSWERS.join(', ')}`);
  if (p.pace !== null && p.pace !== 'staged' && p.pace !== 'continuous') throw new Error(`${STATE_FILE}: pace must be staged or continuous`);
  const cov = p.coverage ?? {};
  if (cov.threshold != null && (Number(cov.threshold) < 0 || Number(cov.threshold) > 100)) throw new Error(`${STATE_FILE}: coverage.threshold must be 0-100`);
  if (p.verify?.status && !['done', 'skipped'].includes(p.verify.status)) throw new Error(`${STATE_FILE}: verify.status must be done or skipped`);
}

export function saveProgress(ws, p) {
  validateProgress(p);
  p.updated = today();
  writeFileEnsured(safeJoin(ws, STATE_FILE), `${JSON.stringify(p, null, 2)}\n`);
  ensureLocallyIgnored(ws, `${ONBOARD_DIR}/`, 'aik onboarding progress, per person (added by aik)');
}

export function resetProgress(ws, { fromStage } = {}) {
  const file = path.join(ws, STATE_FILE);
  if (!fs.existsSync(file)) return null;
  if (fromStage === undefined) { fs.rmSync(file); return null; }
  const p = loadProgress(ws);
  for (const n of STAGES) if (n >= fromStage) delete p.stages[n];
  if (fromStage <= 3) { p.topics = {}; p.chunks = {}; }
  p.finished = null;
  if (fromStage <= 4) p.site = p.site === 'built' || p.site === 'already' ? p.site : null;
  saveProgress(ws, p);
  return p;
}

const pageList = (csv) => [...new Set(String(csv ?? '').split(',').map((s) => s.trim()).filter(Boolean))];

/** Record one step. Returns the progress. `what` is intake | stage | topic | finish | site | pace | inventory | coverage | verify. */
export function mark(ws, what, args = [], { answered, pages, file, reason } = {}) {
  const p = loadProgress(ws) ?? emptyProgress();
  const pg = pageList(pages);
  if (what === 'intake') {
    const list = pageList(answered);
    for (const q of list) if (!INTAKE_QUESTIONS.includes(q)) throw new Error(`"${q}" is not an intake question (${INTAKE_QUESTIONS.join(', ')})`);
    p.intake = { done: today(), answered: [...new Set([...p.intake.answered, ...list])] };
  } else if (what === 'stage') {
    const n = Number(args[0]);
    if (!STAGES.includes(n)) throw new Error('stage takes a number from 1 to 4');
    p.stages[n] = { done: today(), pages: [...new Set([...(p.stages[n]?.pages ?? []), ...pg])] };
  } else if (what === 'topic') {
    const name = args.join(' ').replace(/\s+/g, ' ').trim();
    if (!name) throw new Error('topic takes a short name for what was covered, for example "how a change reaches production"');
    if (name.length > TOPIC_MAX || /[\u0000-\u001f\u007f]/.test(name)) throw new Error(`a topic is one line of at most ${TOPIC_MAX} characters`);
    p.topics[name] = { done: today(), pages: [...new Set([...(p.topics[name]?.pages ?? []), ...pg])] };
  } else if (what === 'finish') {
    p.finished = today();
  } else if (what === 'site') {
    if (!SITE_ANSWERS.includes(args[0])) throw new Error(`site takes ${SITE_ANSWERS.join(', ')}`);
    p.site = args[0];
  } else if (what === 'pace') {
    if (!['staged', 'continuous'].includes(args[0])) throw new Error('pace takes staged or continuous');
    p.pace = args[0];
  } else if (what === 'inventory') {
    p.inventory = { done: today() };
  } else if (what === 'coverage') {
    const sub = args[0];
    const fileArg = args.indexOf('--file');
    const threshArg = args.indexOf('--threshold');
    if (sub === 'threshold') {
      const n = Number(args[1]);
      if (Number.isNaN(n) || n < 0 || n > 100) throw new Error('coverage threshold takes a percent 0-100');
      p.coverage ??= { threshold: 80, baseline: null, latest: null };
      p.coverage.threshold = n;
    } else if (sub === 'baseline' || sub === 'latest') {
      const filePath = file ?? (fileArg >= 0 ? args[fileArg + 1] : null);
      if (!filePath) throw new Error(`coverage ${sub} takes --file <path to coverage --json output>`);
      const abs = path.isAbsolute(filePath) ? filePath : path.join(ws, filePath);
      let raw;
      try { raw = JSON.parse(fs.readFileSync(abs, 'utf8')); } catch (e) { throw new Error(`cannot read coverage JSON at ${filePath}: ${e.message}`); }
      const summary = summarizeCoverageReport(raw);
      if (!summary) throw new Error('coverage JSON is missing total summary');
      p.coverage ??= { threshold: 80, baseline: null, latest: null };
      p.coverage[sub] = { ...summary, recorded: today() };
    } else throw new Error('coverage takes baseline|latest --file <path> or threshold <percent>');
  } else if (what === 'verify') {
    if (args[0] === 'done') p.verify = { status: 'done', recorded: today() };
  else if (args[0] === 'skipped') {
      const why = reason ?? (args[args.indexOf('--reason') + 1]);
      if (!why) throw new Error('verify skipped takes --reason "<why /aik-verify did not run>"');
      p.verify = { status: 'skipped', reason: why, recorded: today() };
    } else throw new Error('verify takes done or skipped --reason');
  } else throw new Error(`unknown step "${what}" (intake, stage, topic, finish, site, pace, inventory, coverage, verify)`);
  saveProgress(ws, p);
  return p;
}

/** Every page the progress says was written, with the step that wrote it. */
export function claimedPages(p) {
  const out = [];
  for (const [n, s] of Object.entries(p.stages)) for (const page of s.pages ?? []) out.push({ page, stage: Number(n) });
  for (const [topic, t] of Object.entries(p.topics ?? {})) for (const page of t.pages ?? []) out.push({ page, stage: 3, topic });
  for (const [role, chunks] of Object.entries(p.chunks ?? {})) for (const [n, c] of Object.entries(chunks)) for (const page of c.pages ?? []) out.push({ page, stage: 3, role, chunk: Number(n) });
  return out;
}

/**
 * Check what the progress claims against what is on disk now: a page that is gone, is a placeholder again, or that check-stale reports as
 * stale / possibly out of date / unknown. `staleStatus` is { path -> status } from check-stale (passed in, so this stays read-only and testable).
 * Returns [{ page, stage, topic?, role?, chunk?, why }].
 */
export function realityCheck(ws, p, staleStatus = {}) {
  const pages = new Map(listPages(ws).map((pg) => [pg.rel, pg]));
  const redo = [];
  for (const c of claimedPages(p)) {
    const page = pages.get(c.page);
    let why = null;
    if (!page || !fs.existsSync(path.join(ws, c.page))) why = 'missing';
    else if (page.data && isPlaceholder(page)) why = 'a placeholder again';
    else if (['stale', 'possibly', 'unknown'].includes(staleStatus[c.page])) why = `out of date (${staleStatus[c.page]})`;
    if (why) redo.push({ ...c, why });
  }
  return redo;
}

/**
 * The next unfinished step, in order: intake, inventory, stage 1, stage 2, stage 3 (the depth topics: the person's time decides when it closes), stage 4
 * (only when a first task is recorded), finish, the site question. A step whose pages are now missing or stale (the `redo` list) comes first: only
 * those are redone.
 */
export function nextStep(p, { firstTask = null, redo = [] } = {}) {
  if (redo.length) {
    const key = (x) => `${x.stage}|${x.topic ?? ''}|${x.role ?? ''}|${x.chunk ?? ''}`;
    const r = redo.slice().sort((a, b) => a.stage - b.stage || (a.chunk ?? 0) - (b.chunk ?? 0))[0];
    return { kind: 'redo', stage: r.stage, topic: r.topic ?? null, role: r.role ?? null, chunk: r.chunk ?? null, pages: redo.filter((x) => key(x) === key(r)).map((x) => x.page), why: r.why };
  }
  if (!p.intake.done) return { kind: 'intake' };
  if (!p.inventory?.done && !p.stages[1]) return { kind: 'inventory' };
  for (const n of [1, 2]) if (!p.stages[n]) return { kind: 'stage', stage: n };
  if (!p.stages[3]) {
    const done = Object.keys(p.topics ?? {}).length + Object.values(p.chunks ?? {}).reduce((n, c) => n + Object.keys(c).length, 0);
    return { kind: 'stage', stage: 3, ...(done ? { note: `${done} topic${done === 1 ? '' : 's'} done so far; take the next one, or close the stage when the person's time is used` } : {}) };
  }
  if (firstTask && !p.stages[4]) return { kind: 'stage', stage: 4 };
  if (!p.finished) return { kind: 'finish' };
  if (p.site === null) return { kind: 'site' };
  return { kind: 'complete' };
}

// ---- has the site been built or published? (read-only, from what `aik publish site` leaves) ----------------------------------------

/**
 * 'published' (the clone knows an origin/gh-pages), 'previewed' (a build exists in .aik/site or the folder the site entry names), 'configured'
 * (a template is chosen under publish:, so someone has started), or 'never'. Reads files and one local git ref; no network, no write.
 */
export function siteSignal(ws, { gitRef = defaultGitRef } = {}) {
  let entry;
  try { entry = (loadConfig(ws, { check: false }).publish ?? []).find((e) => e && e.target === 'site'); } catch { entry = undefined; }
  if (gitRef(ws, 'refs/remotes/origin/gh-pages')) return { state: 'published', why: 'this clone knows a gh-pages branch of origin' };
  const out = entry?.out ? path.resolve(ws, entry.out) : path.join(ws, '.aik', 'site');
  if (fs.existsSync(path.join(out, 'build', 'index.html'))) return { state: 'previewed', why: `a site was built in ${path.relative(ws, out) || out}/build` };
  if (entry?.template !== undefined) return { state: 'configured', why: 'a site template is chosen in aik.config.yaml' };
  return { state: 'never', why: 'no site template is chosen and no build exists' };
}

function defaultGitRef(ws, ref) {
  const gitDir = path.join(ws, '.git');
  if (!fs.existsSync(gitDir)) return false;
  if (fs.existsSync(path.join(gitDir, ref))) return true;
  try { return fs.readFileSync(path.join(gitDir, 'packed-refs'), 'utf8').split('\n').some((l) => l.endsWith(` ${ref}`)); } catch { return false; }
}

/** The explore state's roles and first task, read here so they are not stored twice. */
export function recordedPerson(ws) {
  const s = loadExploreQuietly(ws);
  return { roles: s?.roles?.length ? s.roles : s?.role ? [s.role] : [], firstTask: normalizeFirstTask(s?.first_task) };
}

/** Treat explicit "none" / empty explore first-task as no Stage 4. */
export function normalizeFirstTask(ft) {
  if (ft == null) return null;
  const s = String(ft).trim();
  if (!s) return null;
  if (/^(none|n\/a|na|—|--|-)$/i.test(s)) return null;
  return s;
}
