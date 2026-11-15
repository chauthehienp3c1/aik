// Ownership notes: the owner of an artifact, an ingested document or a code change answers a few questions about it,
// each answer with the line it rests on, and signs the result at a terminal. Answers, never scores.
//
// A note lives in ownership/<path of the target>.md (in the workspace, or in the registered repo the target belongs to),
// written only by scripts/own.mjs record. The agent writes the note; only a person signs it (scripts/own.mjs sign, or
// scripts/work.mjs approve in the same confirmation). Lint warns about a missing, unsigned or outdated note and never blocks;
// only a malformed note or a hand-forged signature is an error.
//
// Targets (the text stored in a note's `target`):
//   work/<ID>/<kind>.md      an artifact of this workspace
//   <source-id>:<path>       a Markdown file inside a registered repo (a clone registered in .aik/local.yaml)
//   source:<id>              a document ingested without a repo behind it (sources/normalized/<id>.md)
//   pr:<source-id>#<number>  a code pull request of a registered repo (quotes are checked at the head commit)
//   change:<source-id>@<branch>  the commits of the current branch of a registered clone, as a pull request would hold them
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { isInside, safeJoin, sha256, today, walk, NAME_RE } from './fs-safe.mjs';
import { splitFrontmatter } from './frontmatter.mjs';
import { setFrontmatterBlock, stripBanner } from './status.mjs';
import { stringify } from './yaml-lite.mjs';
import { loadConfig, loadManifest, loadLocal, saveLocal, loadSchema } from './workspace.mjs';
import { validate } from './schema.mjs';
import { quoteAppearsIn, quoteSegments, normWs, QUOTE_MIN_CHARS, QUOTE_MAX_CHARS, QUOTE_SEGMENT_MIN_CHARS } from './citations.mjs';
import { normalizeBody, LEFT_OUT_RE, workState } from './work.mjs';
import { parseArtifactFileName, resolveLifecycle } from './lifecycle.mjs';
import { SECRET_PATTERNS } from './secrets.mjs';
import { git, stripCredentials } from './git.mjs';
import { hint, inCursor } from './cli-hint.mjs';

export const OWN_DIR = 'ownership';
export const OWN_INDEX = 'ownership/index.md';
/** Everything from this heading on lists notes kept in clones on this machine, so it differs between machines and is not linted. */
export const OTHER_REPOS_HEADING = '## Notes stored in other repositories';

const WORK_RE = /^work\/([A-Za-z0-9][A-Za-z0-9._-]{0,63})\/([a-z0-9][a-z0-9-]*\.md)$/;
const BRANCH_RE = /^[A-Za-z0-9._/-]{1,100}$/;
const SHA_RE = /^[0-9a-f]{7,40}$/;
const NUMBER_RE = /^[1-9]\d{0,8}$/;
const FOCUS_RE = /^[a-z][a-z0-9 -]{0,39}$/;
const FINDING_RE = /^F-\d{4}$/;
const CTRL = /[\u0000-\u001f\u007f]/;
const LETTERS = ['A', 'B', 'C', 'D'];
const MAX_TEXT = 200;
const MAX_WORDS_ANSWER = 300;
const MAX_LIST = 20;

export const OUTCOME = { matches: 'matches', reread: 're-read and agreed', disputed: 'disputed', unsure: 'not sure', answered: 'answered' };
const OUTCOME_WORDS = new Set(Object.values(OUTCOME));

/** An error with something to say to the person; `code` lets callers tell the cases apart, `hint` is the next step. */
export class OwnError extends Error {
  constructor(message, { code = 'invalid', hint: h = null } = {}) {
    super(message);
    this.name = 'OwnError';
    this.code = code;
    this.hint = h;
  }
}

const posix = (p) => p.split(path.sep).join('/');
const ci = (a, b) => String(a).trim().toLowerCase() === String(b).trim().toLowerCase();
const oneLine = (s) => normWs(String(s));
const cell = (s) => String(s ?? '').replace(/\|/g, '\\|').replace(/\s+/g, ' ').trim();

// --- policy and placement --------------------------------------------------------------------------------

/** { mode, questions, expect_tiers } with the defaults: suggest, 3, ['high']. */
export function ownershipPolicy(config) {
  const o = config?.ownership ?? {};
  const mode = ['off', 'suggest', 'expect'].includes(o.mode) ? o.mode : 'suggest';
  const q = Number(o.questions);
  return {
    mode,
    questions: Number.isInteger(q) && q >= 2 && q <= 5 ? q : 3,
    expect_tiers: Array.isArray(o.expect_tiers) ? o.expect_tiers.filter((t) => typeof t === 'string') : ['high'],
  };
}

/** True when a note is expected for an artifact: a person-owned kind, and the mode or the artifact's tier asks for one. */
export function isExpected(policy, art, kindDef) {
  if (policy.mode === 'off' || !kindDef || kindDef.generated) return false;
  return policy.mode === 'expect' || policy.expect_tiers.includes(art?.data?.tier);
}

/** 'repo', 'workspace' or 'ask': this person's remembered choice, else the team default, else ask. */
export function placement(config, local, sourceId) {
  const mine = local?.ownership?.place?.[sourceId];
  if (mine === 'repo' || mine === 'workspace') return mine;
  const team = config?.ownership?.place_default;
  return team === 'repo' || team === 'workspace' ? team : 'ask';
}

function repoEntry(manifest, id) {
  return manifest.sources.find((s) => s.id === id && s.type === 'repo') ?? null;
}

const notRegistered = (id) => new OwnError(`"${id}" is not a registered repo of this workspace`, { code: 'unregistered', hint: `Register it first: ${hint('ingest', `repo <path-to-clone> --id ${id}`)}` });

/** Real path of the clone registered for a repo source on this machine; throws when there is none. */
export function cloneRoot(manifest, local, id) {
  if (!repoEntry(manifest, id)) throw notRegistered(id);
  const root = local?.repo_paths?.[id];
  if (!root || !fs.existsSync(root)) {
    throw new OwnError(`there is no clone of "${id}" registered on this machine`, { code: 'no-clone', hint: `Tell aik where it is: ${hint('ingest', `locate ${id} <path-to-clone>`)}` });
  }
  return fs.realpathSync(root);
}

/** Remember where this person keeps notes for a repo's documents. Leaves every other key of .aik/local.yaml as it was. */
export function setPlacement(ws, sourceId, to) {
  const manifest = loadManifest(ws, { check: false });
  if (!NAME_RE.test(sourceId ?? '') || !repoEntry(manifest, sourceId)) throw notRegistered(sourceId);
  if (to !== 'repo' && to !== 'workspace') throw new OwnError('--to must be "repo" (notes go in that repo, in the same pull request as the document) or "workspace"');
  const local = loadLocal(ws);
  local.ownership = { ...(local.ownership ?? {}), place: { ...(local.ownership?.place ?? {}), [sourceId]: to } };
  saveLocal(ws, local);
  return to;
}

// --- targets ---------------------------------------------------------------------------------------------

function checkRel(rel) {
  if (typeof rel !== 'string' || !rel || rel.length > 300 || CTRL.test(rel) || rel.includes('\\')) throw new OwnError(`"${String(rel).slice(0, 80)}" is not a usable path`);
  const parts = rel.split('/');
  if (rel.startsWith('/') || parts.some((p) => p === '' || p === '.' || p === '..')) throw new OwnError(`path "${rel}" must be relative and must not contain "..", "." or empty parts`);
  if (!rel.endsWith('.md')) throw new OwnError(`${rel}: only Markdown documents (.md) get a note`);
  if (parts[0] === OWN_DIR) throw new OwnError(`${rel} is itself an ownership note; a note has no note`);
  if (parts[0] === '.git') throw new OwnError(`${rel} is inside .git`);
  return rel;
}

const checkBranch = (b) => {
  if (!BRANCH_RE.test(b ?? '') || b.includes('..') || b.startsWith('-') || b.startsWith('/') || b.endsWith('/') || b.endsWith('.lock')) {
    throw new OwnError(`"${String(b).slice(0, 80)}" is not a usable branch name (letters, digits, . _ - and /, up to 100)`);
  }
  return b;
};

function workTarget(rel) {
  const m = WORK_RE.exec(rel);
  if (m && LEFT_OUT_RE.test(m[2])) throw new OwnError(`${rel} is a generated left-out list, not an artifact`);
  if (!m || rel.includes('..')) throw new OwnError(`"${rel}" is not a work artifact path like work/PEB-42/story.md`);
  return { type: 'work', id: rel, rel, workId: m[1], file: m[2] };
}

/** Which registered clone, or this workspace's work/, a file belongs to. Refuses a symlink that leaves a clone. */
function locatePath(ws, abs, real, local, manifest) {
  const wsReal = fs.realpathSync(ws);
  if (isInside(wsReal, real)) {
    const rel = posix(path.relative(wsReal, real));
    if (rel.startsWith('work/')) return { kind: 'work', rel };
  }
  let best = null;
  for (const s of manifest.sources.filter((x) => x.type === 'repo')) {
    const root = local?.repo_paths?.[s.id];
    if (!root || !fs.existsSync(root)) continue;
    const rootReal = fs.realpathSync(root);
    const lexical = isInside(path.resolve(root), abs) || isInside(rootReal, abs);
    const inside = isInside(rootReal, real);
    if (lexical && !inside) throw new OwnError(`${abs} leaves the clone of "${s.id}" through a symlink`, { code: 'symlink' });
    if (inside && (!best || rootReal.length > best.root.length)) best = { kind: 'repo', sourceId: s.id, root: rootReal, rel: posix(path.relative(rootReal, real)) };
  }
  if (best) return best;
  if (isInside(wsReal, real)) return { kind: 'workspace', rel: posix(path.relative(wsReal, real)) };
  return null;
}

function expandPath(s, cwd) {
  const expanded = s === '~' || s.startsWith('~/') ? path.join(os.homedir(), s.slice(1)) : s;
  return { expanded, abs: path.resolve(cwd, expanded) };
}

/** Existing absolute path for what a person typed (relative to where they are, then to the workspace), or throws. */
function existingPath(ws, s, cwd) {
  const { expanded, abs } = expandPath(s, cwd);
  if (fs.existsSync(abs)) return abs;
  if (!path.isAbsolute(expanded) && fs.existsSync(path.resolve(ws, expanded))) return path.resolve(ws, expanded);
  throw new OwnError(`path does not exist: ${s}`, { code: 'no-path' });
}

function notInARegisteredRepo(dir) {
  let root = null;
  try { root = git(['-C', dir, 'rev-parse', '--show-toplevel']).trim(); } catch { /* not in a repository */ }
  if (root) return new OwnError(`${root} is not a registered repo`, { code: 'unregistered', hint: `Register it first: ${hint('ingest', `repo ${root} --id <id>`)}` });
  return new OwnError(`${dir} is not inside a registered repo or this workspace's work/`, { code: 'unregistered', hint: `A document must be in a repo registered with ${hint('ingest', 'repo <path-to-clone> --id <id>')}, or in work/.` });
}

/** The target a file path stands for (see the header for the forms). */
function targetOfFile(ws, abs, local, manifest) {
  const real = fs.realpathSync(abs);
  if (!fs.statSync(real).isFile()) throw new OwnError(`${abs} is a folder, not a document`);
  const at = locatePath(ws, abs, real, local, manifest);
  if (!at) throw notInARegisteredRepo(path.dirname(real));
  if (at.kind === 'work') return workTarget(at.rel);
  if (at.kind === 'workspace') throw new OwnError(`${at.rel} is inside the workspace but outside work/; only work artifacts and files of registered repos get a note in this version`, { code: 'workspace-file' });
  checkRel(at.rel);
  return { type: 'repo', id: `${at.sourceId}:${at.rel}`, sourceId: at.sourceId, rel: at.rel };
}

/**
 * Parse what names a target: work/<ID>/<kind>.md, source:<id>, pr:<id>#<n>, change:<id>@<branch>, <source-id>:<path>, or a file path.
 * Returns { type, id, ... } where `id` is the canonical text stored in a note's `target`. Throws OwnError.
 */
export function parseTarget(ws, str, local, { manifest, cwd = process.cwd() } = {}) {
  manifest ??= loadManifest(ws, { check: false });
  local ??= loadLocal(ws);
  const s = String(str ?? '').trim();
  if (!s || CTRL.test(s) || s.length > 400) throw new OwnError('give a target: work/<ID>/<kind>.md, <source-id>:<path>, source:<id>, pr:<source-id>#<number>, change:<source-id>@<branch> or a file path');
  if (s.startsWith('work/')) return workTarget(s);
  let m;
  if ((m = /^source:(.*)$/.exec(s))) {
    if (!NAME_RE.test(m[1])) throw new OwnError(`"${m[1].slice(0, 80)}" is not a source id`);
    if (!manifest.sources.some((x) => x.id === m[1])) throw new OwnError(`source "${m[1]}" is not ingested`, { code: 'not-ingested', hint: `${inCursor('/aik-ingest')} with that document` });
    return { type: 'source', id: `source:${m[1]}`, sourceId: m[1] };
  }
  if ((m = /^pr:([^#]*)#(.*)$/.exec(s))) {
    if (!NAME_RE.test(m[1])) throw new OwnError(`"${m[1].slice(0, 80)}" is not a source id`);
    if (!NUMBER_RE.test(m[2])) throw new OwnError(`"${m[2].slice(0, 40)}" is not a pull request number`);
    if (!repoEntry(manifest, m[1])) throw notRegistered(m[1]);
    return { type: 'pr', id: `pr:${m[1]}#${m[2]}`, sourceId: m[1], number: m[2] };
  }
  if ((m = /^change:([^@]*)@(.*)$/.exec(s))) {
    if (!NAME_RE.test(m[1])) throw new OwnError(`"${m[1].slice(0, 80)}" is not a source id`);
    if (!repoEntry(manifest, m[1])) throw notRegistered(m[1]);
    return { type: 'change', id: `change:${m[1]}@${checkBranch(m[2])}`, sourceId: m[1], branch: m[2] };
  }
  if ((m = /^([a-z0-9][a-z0-9-]{0,62}):(?!\/\/)(.+)$/.exec(s))) {
    if (!repoEntry(manifest, m[1])) throw notRegistered(m[1]);
    checkRel(m[2]);
    return { type: 'repo', id: `${m[1]}:${m[2]}`, sourceId: m[1], rel: m[2] };
  }
  return targetOfFile(ws, existingPath(ws, s, cwd), local, manifest);
}

// --- reading the target ----------------------------------------------------------------------------------

function readText(file, what) {
  try { return fs.readFileSync(file, 'utf8'); } catch { throw new OwnError(`${what} does not exist`, { code: 'target-missing' }); }
}

function bodyOf(raw) {
  try {
    const { data, body } = splitFrontmatter(raw);
    return data ? body : raw;
  } catch { return raw; }
}

export function cloneHead(root) {
  return git(['-C', root, 'rev-parse', 'HEAD']).trim();
}

/** The text a quote must come from: `text` (to check against) and `raw` (to find the line number in). */
export function targetText(ws, target, { head, path: rel, local, manifest } = {}) {
  manifest ??= loadManifest(ws, { check: false });
  local ??= loadLocal(ws);
  if (target.type === 'work') {
    const raw = readText(safeJoin(ws, target.rel), target.rel);
    return { text: stripBanner(bodyOf(raw)), raw, label: target.rel };
  }
  if (target.type === 'source') {
    const entry = manifest.sources.find((x) => x.id === target.sourceId);
    const rel0 = entry?.normalized ?? `sources/normalized/${target.sourceId}.md`;
    const raw = readText(safeJoin(ws, rel0), rel0);
    return { text: bodyOf(raw), raw, label: `source:${target.sourceId}` };
  }
  const root = cloneRoot(manifest, local, target.sourceId);
  if (target.type === 'repo') {
    const file = safeJoin(root, checkRel(target.rel));
    if (!fs.existsSync(file) || !fs.statSync(file).isFile()) throw new OwnError(`${target.rel} does not exist in the clone of "${target.sourceId}"`, { code: 'target-missing' });
    const raw = fs.readFileSync(file, 'utf8');
    return { text: raw, raw, label: target.rel, commit: cloneHead(root) };
  }
  // pr and change: the file as it is at the head commit
  if (!SHA_RE.test(head ?? '')) throw new OwnError('head must be a commit hash (7 to 40 hex characters)');
  if (typeof rel !== 'string' || rel.startsWith('-') || rel.startsWith('/') || rel.split('/').some((p) => p === '..' || p === '' || p === '.') || rel.length > 300 || CTRL.test(rel)) {
    throw new OwnError(`path "${String(rel).slice(0, 80)}" must be a relative file path in the repo without ".." and not starting with "-"`);
  }
  let raw;
  try { raw = git(['-C', root, 'show', `${head}:${rel}`]); } catch { throw new OwnError(`${rel} does not exist in "${target.sourceId}" at ${head}`, { code: 'target-missing' }); }
  return { text: raw, raw, label: rel, commit: head };
}

/** 1-based line of the first segment of a quote in a text (whitespace-insensitive), or null. */
export function lineOf(raw, quote) {
  const seg = quoteSegments(quote)[0];
  if (!seg) return null;
  const src = raw.replace(/\r\n?/g, '\n');
  let norm = '';
  const lineAt = [];
  let line = 1;
  let space = false;
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (/\s/.test(ch)) { if (ch === '\n') line++; if (norm) space = true; continue; }
    if (space) { norm += ' '; lineAt.push(line); space = false; }
    norm += ch;
    lineAt.push(line);
  }
  const at = norm.indexOf(seg);
  return at === -1 ? null : lineAt[at];
}

// --- git: the change on a branch -------------------------------------------------------------------------

function defaultBranch(root) {
  const g = (...a) => git(['-C', root, ...a]).trim();
  try {
    const ref = g('symbolic-ref', '--short', 'refs/remotes/origin/HEAD');
    if (/^origin\/[A-Za-z0-9._/-]+$/.test(ref)) { g('rev-parse', '--verify', '--quiet', `${ref}^{commit}`); return { name: ref.slice('origin/'.length), ref }; }
  } catch { /* no origin/HEAD: try the usual names */ }
  for (const name of ['main', 'master']) {
    for (const ref of [`refs/heads/${name}`, `refs/remotes/origin/${name}`]) {
      try { g('rev-parse', '--verify', '--quiet', `${ref}^{commit}`); return { name, ref }; } catch { /* next */ }
    }
  }
  return null;
}

/** The change on the clone's current branch: { branch, defaultBranch, base, head, files } or { problem }. */
export function branchChange(root) {
  const g = (...a) => git(['-C', root, ...a]).trim();
  let branch;
  try { branch = g('symbolic-ref', '--short', 'HEAD'); } catch { return { problem: `${root} is on a detached HEAD, so there is no branch to describe` }; }
  try { checkBranch(branch); } catch { return { problem: `the branch name "${branch.slice(0, 60)}" is not supported (letters, digits, . _ - and /)` }; }
  const def = defaultBranch(root);
  if (!def) return { problem: 'cannot tell which branch is the default one (no main, master or origin/HEAD)' };
  if (branch === def.name) return { problem: `${root} is on its default branch (${branch}), so there is no change of its own to describe` };
  let head;
  let base;
  try { head = g('rev-parse', 'HEAD'); base = g('merge-base', 'HEAD', def.ref); } catch { return { problem: `branch ${branch} shares no history with ${def.name}` }; }
  if (base === head) return { problem: `branch ${branch} has no commits that ${def.name} lacks, so there is no change of its own to describe` };
  const files = g('diff', '--name-only', base, head, '--').split('\n').filter(Boolean);
  return { branch, defaultBranch: def.name, base, head, files };
}

// --- the note: validating the input, rendering, parsing --------------------------------------------------

function titleOf(target) {
  if (target.type === 'work') return `${target.workId} ${target.file.replace(/\.md$/, '')}`;
  if (target.type === 'repo') return target.rel;
  if (target.type === 'source') return target.sourceId;
  if (target.type === 'pr') return `${target.sourceId} pull request #${target.number}`;
  return `${target.sourceId} branch ${target.branch}`;
}

const asText = (v, what, max, problems, { allowEmpty = false } = {}) => {
  if (typeof v !== 'string') { problems.push(`${what} must be text`); return ''; }
  const t = oneLine(v);
  if (!t && !allowEmpty) problems.push(`${what} is empty`);
  if (t.length > max) problems.push(`${what} is ${t.length} characters; at most ${max}`);
  if (CTRL.test(t)) problems.push(`${what} contains control characters`);
  return t;
};

function workOwner(ws, target) {
  try {
    const { data } = splitFrontmatter(fs.readFileSync(safeJoin(ws, target.rel), 'utf8'));
    return typeof data?.owner === 'string' ? data.owner : null;
  } catch { return null; }
}

const OPTION_LIMIT = { min: 3, max: 4 };

/**
 * Check what the skill wrote and derive the note from it. `outcome` in the input is ignored: it is worked out here from the
 * answer, so an agent cannot record a match that is not one. Returns { note, problems }; with problems, nothing may be written.
 */
export function validateInput(ws, input, { config, local, manifest, cwd } = {}) {
  config ??= loadConfig(ws, { check: false });
  manifest ??= loadManifest(ws, { check: false });
  local ??= loadLocal(ws);
  const problems = [];
  if (!input || typeof input !== 'object' || Array.isArray(input)) return { note: null, problems: ['the input must be a JSON object with target, owner and items'] };
  let target;
  try { target = parseTarget(ws, input.target, local, { manifest, cwd }); } catch (e) { return { note: null, problems: [e.message], hint: e.hint ?? null }; }

  const owner = asText(input.owner, 'owner', 120, problems);
  if (target.type === 'work' && owner) {
    const art = workOwner(ws, target);
    if (art === null) problems.push(`${target.rel} does not exist or has no owner`);
    else if (!ci(art, owner)) problems.push(`owner "${owner}" is not the owner of ${target.rel} ("${art}"); the owner answers, nobody else`);
  }

  let head = null;
  let base = null;
  let commit = null;
  if (target.type === 'pr' || target.type === 'change') {
    if (typeof input.head !== 'string' || !SHA_RE.test(input.head)) problems.push('head must be a commit hash (7 to 40 hex characters) for a pull request or a change');
    else {
      head = input.head;
      try {
        const root = cloneRoot(manifest, local, target.sourceId);
        try { git(['-C', root, 'cat-file', '-e', `${head}^{commit}`]); } catch { problems.push(`commit ${head} is not in the clone of "${target.sourceId}"; fetch it first`); head = null; }
        if (head && target.type === 'change') {
          try { git(['-C', root, 'merge-base', '--is-ancestor', head, `refs/heads/${target.branch}`]); } catch { problems.push(`commit ${head} is not on branch ${target.branch} of "${target.sourceId}"`); head = null; }
          if (head) { const ch = branchChange(root); base = ch.base ?? null; if (!base) problems.push(ch.problem); }
        }
      } catch (e) { problems.push(e.message); head = null; }
    }
  }

  const findings = [];
  if (input.findings !== undefined) {
    if (!Array.isArray(input.findings) || input.findings.length > 10) problems.push('findings must be a list of at most 10 finding ids');
    else for (const f of input.findings) {
      if (typeof f !== 'string' || !FINDING_RE.test(f)) problems.push(`finding "${String(f).slice(0, 20)}" is not an id like F-0001`);
      else if (!fs.existsSync(path.join(ws, 'findings', `${f}.md`))) problems.push(`finding ${f} does not exist in findings/`);
      else if (!findings.includes(f)) findings.push(f);
    }
  }

  const raw = Array.isArray(input.items) ? input.items : null;
  const items = [];
  if (!raw) problems.push('items must be a list of 2 to 5 questions');
  else {
    if (raw.length < 2 || raw.length > 5) problems.push(`${raw.length} item(s): ask 2 to 5 questions`);
    const texts = new Map();
    raw.forEach((it, i) => {
      const at = `item ${i + 1}`;
      if (!it || typeof it !== 'object' || Array.isArray(it)) { problems.push(`${at} must be an object`); return; }
      if (it.type !== 'choice' && it.type !== 'words') { problems.push(`${at}: type must be "choice" or "words"`); return; }
      const out = { n: i + 1, type: it.type };
      if (typeof it.focus !== 'string' || !FOCUS_RE.test(it.focus)) problems.push(`${at}: focus must be a short lowercase label such as "boundary" (letters, digits, spaces, hyphens)`);
      out.focus = String(it.focus ?? '');
      out.question = asText(it.question, `${at}: question`, MAX_TEXT, problems);

      if (it.type === 'choice') {
        const opts = Array.isArray(it.options) ? it.options.map((o) => asText(o, `${at}: an option`, MAX_TEXT, problems)) : null;
        if (!opts || opts.length < OPTION_LIMIT.min || opts.length > OPTION_LIMIT.max) problems.push(`${at}: give 3 or 4 options`);
        else if (new Set(opts.map((o) => o.toLowerCase())).size !== opts.length) problems.push(`${at}: the options must all be different`);
        out.options = opts ?? [];
        const n = out.options.length;
        if (!Number.isInteger(it.expected) || it.expected < 1 || it.expected > n) problems.push(`${at}: expected must be the number (1 to ${n}) of the option the artifact supports`);
        if (!Number.isInteger(it.answer) || it.answer < 0 || it.answer > n) problems.push(`${at}: answer must be 0 (not sure) or the option number the owner picked (1 to ${n})`);
        else if (it.answer === 0) out.outcome = OUTCOME.unsure;
        else if (it.answer === it.expected) out.outcome = OUTCOME.matches;
        else if (it.resolution === 'reread') out.outcome = OUTCOME.reread;
        else if (it.resolution === 'disputed') out.outcome = OUTCOME.disputed;
        else problems.push(`${at}: the answer differs from what the artifact supports, so resolution must be "reread" (the owner misread it) or "disputed" (the artifact is wrong or unclear)`);
        out.answer = Number.isInteger(it.answer) ? it.answer : 0;
      } else {
        const a = asText(it.answer ?? '', `${at}: answer`, MAX_WORDS_ANSWER, problems, { allowEmpty: true });
        out.answer = a;
        out.outcome = a ? OUTCOME.answered : OUTCOME.unsure;
      }

      // the quote: required, within the length limits, and word for word in the target
      const quote = typeof it.quote === 'string' ? normWs(it.quote) : '';
      const segs = quoteSegments(quote);
      const total = segs.join('').length;
      let loc = null;
      if (!quote) problems.push(`${at}: quote is required: the line of the target the question rests on, copied word for word`);
      else if (total < QUOTE_MIN_CHARS) problems.push(`${at}: quote is only ${total} characters; at least ${QUOTE_MIN_CHARS}`);
      else if (total > QUOTE_MAX_CHARS) problems.push(`${at}: quote is ${total} characters; at most ${QUOTE_MAX_CHARS}`);
      else if (segs.some((s) => s.length < QUOTE_SEGMENT_MIN_CHARS)) problems.push(`${at}: a fragment of the quote between "..." is shorter than ${QUOTE_SEGMENT_MIN_CHARS} characters`);
      else {
        const wantsPath = target.type === 'pr' || target.type === 'change';
        const key = wantsPath ? `path:${it.path}` : 'self';
        try {
          if (wantsPath && !head) throw new OwnError('a valid head is needed to read the file');
          if (!texts.has(key)) texts.set(key, targetText(ws, target, { head, path: it.path, local, manifest }));
          const t = texts.get(key);
          if (!quoteAppearsIn(t.text, quote)) problems.push(`${at}: the quote does not appear word for word in ${t.label}`);
          else { loc = { label: t.label, line: lineOf(t.raw, quote) ?? lineOf(t.text, quote) ?? 1 }; if (t.commit && target.type === 'repo') commit = t.commit; }
        } catch (e) { problems.push(`${at}: ${e.message}`); }
      }
      out.quote = quote;
      out.loc = loc?.label ?? '';
      out.line = loc?.line ?? 0;
      items.push(out);
    });
    if (!items.some((x) => x.type === 'choice')) problems.push('at least one item must be a "choice"');
    if (items.filter((x) => x.type === 'words').length !== 1) problems.push('exactly one item must be "words": the owner\'s own sentence');
  }

  const strings = [owner, ...items.flatMap((x) => [x.focus, x.question, x.quote, typeof x.answer === 'string' ? x.answer : '', ...(x.options ?? [])])];
  for (const s of strings) for (const [re, what] of SECRET_PATTERNS) if (re.test(s)) problems.push(`looks like a ${what}; a note never contains secrets: say where it is configured instead`);

  const date = today();
  const data = {
    title: `Ownership note: ${titleOf(target)}`.slice(0, 120),
    target: target.id,
    target_type: target.type,
    owner,
    date,
    ...(findings.length ? { findings } : {}),
    ...(commit ? { commit } : {}),
    ...(head ? { head } : {}),
    ...(base ? { base } : {}),
  };
  return { note: problems.length ? null : { target, data, items }, problems };
}

const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);

function renderItem(it) {
  const out = [`## ${it.n}. ${cap(it.focus)}`, '', `**Question.** ${it.question}`, ''];
  if (it.type === 'choice') {
    it.options.forEach((o, i) => out.push(`- ${LETTERS[i]}. ${o}`));
    out.push('');
    out.push(`**Answer.** ${it.answer === 0 ? 'Not sure' : LETTERS[it.answer - 1]}`);
  } else out.push(`**Answer.** ${it.answer || 'Not sure'}`);
  out.push(`**Outcome.** ${it.outcome}`);
  out.push(`**The artifact says** (${it.loc} L${it.line}): "${it.quote}"`);
  return out;
}

/** The Markdown file text for a validated note (no `signed` block: only a person adds that). */
export function renderNote(note) {
  const body = [`# ${note.data.title}`, '', ...note.items.flatMap((it, i) => [...(i ? [''] : []), ...renderItem(it)])].join('\n');
  return `---\n${stringify(note.data).trimEnd()}\n---\n\n${body}\n`;
}

function parseItems(body) {
  const problems = [];
  const items = [];
  const lines = body.replace(/\r\n?/g, '\n').split('\n');
  let cur = null;
  const flush = () => { if (cur) items.push(cur); cur = null; };
  for (const line of lines) {
    let m;
    if ((m = /^## (\d+)\. (.+)$/.exec(line))) { flush(); cur = { n: Number(m[1]), focus: m[2].charAt(0).toLowerCase() + m[2].slice(1), options: [] }; continue; }
    if (!cur) continue;
    if ((m = /^\*\*Question\.\*\* (.+)$/.exec(line))) cur.question = m[1];
    else if ((m = /^- ([A-D])\. (.+)$/.exec(line))) { if (LETTERS[cur.options.length] !== m[1]) problems.push(`item ${cur.n}: options must run A, B, C...`); cur.options.push(m[2]); }
    else if ((m = /^\*\*Answer\.\*\* (.+)$/.exec(line))) cur.answerText = m[1];
    else if ((m = /^\*\*Outcome\.\*\* (.+)$/.exec(line))) cur.outcome = m[1];
    else if ((m = /^\*\*The artifact says\*\* \((.+?) L(\d+)\): "(.*)"$/.exec(line))) { cur.loc = m[1]; cur.line = Number(m[2]); cur.quote = m[3]; }
  }
  flush();
  items.forEach((it, i) => {
    const at = `item ${it.n}`;
    if (it.n !== i + 1) problems.push(`${at}: items must be numbered 1, 2, 3...`);
    for (const k of ['question', 'answerText', 'outcome', 'quote']) if (it[k] === undefined) problems.push(`${at}: missing ${k === 'answerText' ? 'answer' : k}`);
    if (it.outcome !== undefined && !OUTCOME_WORDS.has(it.outcome)) problems.push(`${at}: unknown outcome "${it.outcome}"`);
    it.type = it.options.length ? 'choice' : 'words';
    if (it.type === 'choice') {
      if (it.options.length < 3) problems.push(`${at}: a choice has 3 or 4 options`);
      const a = it.answerText === 'Not sure' ? 0 : LETTERS.indexOf(it.answerText ?? '') + 1;
      if (a < 0 || (a > it.options.length)) problems.push(`${at}: the answer is not one of the options`);
      it.answer = a;
      if ((it.outcome === OUTCOME.unsure) !== (a === 0)) problems.push(`${at}: outcome "${it.outcome}" does not fit the answer`);
      if (it.outcome === OUTCOME.answered) problems.push(`${at}: "answered" is for the own-words question`);
    } else {
      it.answer = it.outcome === OUTCOME.unsure ? '' : it.answerText ?? '';
      if (it.outcome !== OUTCOME.unsure && it.outcome !== OUTCOME.answered) problems.push(`${at}: the own-words question is "answered" or "not sure"`);
    }
  });
  if (!items.length) problems.push('the note has no questions');
  return { items, problems };
}

/** { data, body, bodyStartLine, items, problems } or { error } when the file cannot be read as a note. */
export function parseNote(text) {
  let fm;
  try { fm = splitFrontmatter(text); } catch (e) { return { error: e.message }; }
  if (!fm.data) return { error: 'the note has no frontmatter block' };
  const { items, problems } = parseItems(fm.body);
  return { data: fm.data, body: fm.body, bodyStartLine: fm.bodyStartLine, items, problems };
}

/** Hash of what the owner signed: who, what, when, against which commit, and every answer. */
export function noteHash(data, body) {
  return sha256(JSON.stringify({
    target: data.target ?? null, target_type: data.target_type ?? null, owner: data.owner ?? null, date: data.date ?? null,
    commit: data.commit ?? null, head: data.head ?? null, base: data.base ?? null, findings: data.findings ?? null,
    body: normalizeBody(body),
  }));
}

// --- where a note lives ----------------------------------------------------------------------------------

/** { root, rel, abs } for a note: `rel` is relative to `root` (the workspace or the clone). Throws needs-placement when it must be asked. */
export function notePath(ws, target, place, local, manifest) {
  manifest ??= loadManifest(ws, { check: false });
  local ??= loadLocal(ws);
  let root = ws;
  let parts;
  if (target.type === 'work') parts = target.rel.split('/');
  else if (target.type === 'source') parts = ['source', `${target.sourceId}.md`];
  else if (target.type === 'pr') parts = ['pr', target.sourceId, `${target.number}.md`];
  else {
    const rel = target.type === 'repo' ? target.rel.split('/') : ['change', `${target.branch.replace(/\//g, '-')}.md`];
    if (place === 'repo') { root = cloneRoot(manifest, local, target.sourceId); parts = rel; }
    else if (place === 'workspace') parts = [target.sourceId, ...rel];
    else throw new OwnError(`nothing is remembered yet about where notes for "${target.sourceId}" go`, { code: 'needs-placement', hint: `Ask the person, then run: ${hint('own', `place ${target.sourceId} --to repo|workspace`)}` });
  }
  const abs = safeJoin(root, OWN_DIR, ...parts);
  if (!abs.endsWith('.md')) throw new OwnError('a note is a .md file');
  return { root, rel: [OWN_DIR, ...parts].join('/'), abs };
}

/** Where the note for a target is (or would be) written with the placement this person has chosen. */
export function locateNote(ws, targetStr, { config, local, manifest, cwd } = {}) {
  config ??= loadConfig(ws, { check: false });
  manifest ??= loadManifest(ws, { check: false });
  local ??= loadLocal(ws);
  const target = parseTarget(ws, targetStr, local, { manifest, cwd });
  const place = target.type === 'repo' || target.type === 'change' ? placement(config, local, target.sourceId) : null;
  const loc = notePath(ws, target, place, local, manifest);
  return { target, place, ...loc, exists: fs.existsSync(loc.abs) };
}

/** Validate, write the note (replacing the previous one for that target, which drops its signature) and regenerate the index. */
export function recordNote(ws, input, { config, local, manifest, cwd } = {}) {
  config ??= loadConfig(ws, { check: false });
  manifest ??= loadManifest(ws, { check: false });
  local ??= loadLocal(ws);
  const { note, problems, hint: h } = validateInput(ws, input, { config, local, manifest, cwd });
  if (problems.length) return { problems, hint: h ?? null };
  const place = note.target.type === 'repo' || note.target.type === 'change' ? placement(config, local, note.target.sourceId) : null;
  const loc = notePath(ws, note.target, place, local, manifest);
  if (fs.existsSync(loc.abs)) {
    const prev = parseNote(fs.readFileSync(loc.abs, 'utf8'));
    if (prev.data?.target && prev.data.target !== note.data.target) throw new OwnError(`${loc.rel} already holds the note for ${prev.data.target}; two targets would share one file`, { code: 'collision' });
  }
  fs.mkdirSync(path.dirname(loc.abs), { recursive: true });
  fs.writeFileSync(loc.abs, renderNote(note));
  writeIndex(ws, { local, manifest, config });
  return { note, ...loc, place, problems: [] };
}

// --- state of a note -------------------------------------------------------------------------------------

/**
 * What a note says about itself and its target:
 *   broken        it cannot be read as a note (see `problems`)
 *   signed        'none' | 'current' | 'invalid' (the signature does not match the text: hand-written or edited after signing)
 *   fresh         'current' | 'outdated' (a quoted line is no longer in the target); pr and change notes are snapshots: always current
 *   staleItems    the numbers of the items whose quote is gone
 *   targetMissing the target no longer exists; unchecked: there is no clone on this machine to check it against
 */
export function noteState(ws, file, { local, manifest } = {}) {
  manifest ??= loadManifest(ws, { check: false });
  local ??= loadLocal(ws);
  const out = { file, parsed: null, broken: false, problems: [], signed: 'none', fresh: 'current', staleItems: [], targetMissing: false, unchecked: false, target: null };
  const p = parseNote(fs.readFileSync(file, 'utf8'));
  out.parsed = p;
  if (p.error) { out.broken = true; out.problems.push(p.error); return out; }
  out.problems.push(...p.problems, ...validate(p.data, loadSchema('ownership')));
  if (out.problems.length) { out.broken = true; return out; }
  if (p.data.signed) out.signed = p.data.signed.content_hash === noteHash(p.data, p.body) ? 'current' : 'invalid';
  let target;
  try { target = parseTarget(ws, p.data.target, local, { manifest }); } catch (e) { out.targetMissing = true; out.problems.push(e.message); return out; }
  out.target = target;
  if (target.type === 'pr' || target.type === 'change') return out;
  try {
    const t = targetText(ws, target, { local, manifest });
    out.staleItems = p.items.filter((it) => !quoteAppearsIn(t.text, it.quote)).map((it) => it.n);
    if (out.staleItems.length) out.fresh = 'outdated';
  } catch (e) {
    if (e.code === 'no-clone') out.unchecked = true;
    else if (e.code === 'target-missing') { out.targetMissing = true; out.problems.push(e.message); } else throw e;
  }
  return out;
}

const countUnsure = (items) => items.filter((it) => it.outcome === OUTCOME.unsure).length;

/** The banner input for one artifact: a note or an expectation, or null when there is nothing to say (see workBanner). */
export function bannerInput(ws, art, kindDef, policy, ctx = {}) {
  const st = workState(art.data, art.body);
  const expected = st.approval === 'current' && isExpected(policy, art, kindDef);
  const file = path.join(ws, OWN_DIR, art.rel);
  if (!fs.existsSync(file)) return expected ? { state: 'none', expected: true } : null;
  const s = noteState(ws, file, ctx);
  if (s.broken) return expected ? { state: 'none', expected: true } : null;
  const state = s.fresh === 'outdated' ? 'outdated' : s.signed === 'current' ? 'signed' : 'unsigned';
  return { state, owner: s.parsed.data.owner, date: s.parsed.data.date, unsure: countUnsure(s.parsed.items), expected };
}

/** The note file for a work artifact, or null. */
export function workNoteFile(ws, rel) {
  const file = path.join(ws, OWN_DIR, rel);
  return fs.existsSync(file) ? file : null;
}

// --- signing ---------------------------------------------------------------------------------------------

function assertNoteFile(ws, abs, local, manifest) {
  const real = fs.existsSync(abs) ? fs.realpathSync(abs) : abs;
  if (!real.endsWith('.md')) throw new OwnError('a note is a .md file');
  const roots = [fs.realpathSync(ws), ...manifest.sources.filter((s) => s.type === 'repo').map((s) => local?.repo_paths?.[s.id]).filter((r) => r && fs.existsSync(r)).map((r) => fs.realpathSync(r))];
  if (!roots.some((r) => isInside(path.join(r, OWN_DIR), real))) throw new OwnError(`${abs} is not under ownership/ of this workspace or of a registered repo`);
}

/**
 * Record that `name` signed the note: a `signed` block with a hash of the note's text, so editing the note afterwards shows the
 * signature as invalid. The part that is not interactive; scripts/own.mjs wraps it in the person-at-a-terminal check. Exported for tests.
 */
export function signNote(ws, file, name, date = today()) {
  const manifest = loadManifest(ws, { check: false });
  const local = loadLocal(ws);
  const abs = path.resolve(ws, file);
  assertNoteFile(ws, abs, local, manifest);
  const who = oneLine(name ?? '');
  if (!who || who.length > 120) throw new OwnError('say who is signing: a name of 1 to 120 characters');
  const text = readText(abs, file);
  const before = noteState(ws, abs, { local, manifest });
  if (before.broken) throw new OwnError(`${file} is not a valid note: ${before.problems[0]}`);
  if (before.fresh === 'outdated') throw new OwnError(`${file} is outdated: lines it quotes have changed, so ask the owner to record it again`, { code: 'outdated' });
  fs.writeFileSync(abs, setFrontmatterBlock(text, 'signed', { signed_by: who, date, content_hash: noteHash(before.parsed.data, before.parsed.body) }));
  writeIndex(ws, { local, manifest });
  return noteState(ws, abs, { local, manifest });
}

// --- the index and the list ------------------------------------------------------------------------------

/**
 * Every note of this workspace's ownership/ and, unless `clones` is false, of ownership/ in each registered clone on this machine.
 * { notes, notScanned }: a registered repo with no clone here is listed in notScanned, never an error.
 */
export function listNotes(ws, { local, manifest, clones = true } = {}) {
  manifest ??= loadManifest(ws, { check: false });
  local ??= loadLocal(ws);
  const notes = [];
  const notScanned = [];
  const scan = (root, store) => {
    const dir = path.join(root, OWN_DIR);
    for (const rel of walk(dir)) {
      if (!rel.endsWith('.md') || (store === 'workspace' && rel === 'index.md')) continue;
      const file = path.join(dir, rel);
      if (store !== 'workspace') {
        // a repo may keep other Markdown under ownership/: only files that declare themselves ownership notes are ours
        let data = null;
        try { data = splitFrontmatter(fs.readFileSync(file, 'utf8')).data; } catch { data = null; }
        if (!data || typeof data.target_type !== 'string') continue;
      }
      notes.push({ file, store, rel, state: noteState(ws, file, { local, manifest }) });
    }
  };
  scan(ws, 'workspace');
  if (clones) {
    for (const s of manifest.sources.filter((x) => x.type === 'repo')) {
      const root = local?.repo_paths?.[s.id];
      if (root && fs.existsSync(root)) scan(fs.realpathSync(root), s.id);
      else notScanned.push(s.id);
    }
  }
  notes.sort((a, b) => (a.store === b.store ? a.rel.localeCompare(b.rel) : a.store === 'workspace' ? -1 : a.store.localeCompare(b.store)));
  return { notes, notScanned };
}

export function stateWords(n) {
  const s = n.state;
  if (s.broken) return 'unreadable';
  const out = [s.signed === 'current' ? 'signed' : s.signed === 'invalid' ? 'signature invalid' : 'not signed'];
  if (s.fresh === 'outdated') out.push('outdated');
  if (s.targetMissing) out.push('target missing');
  return out.join(', ');
}

function kindOf(n, lc) {
  const t = n.state.parsed?.data?.target_type;
  if (t === 'work') return parseArtifactFileName(lc, path.basename(n.state.parsed.data.target))?.kind ?? 'work';
  return { repo: 'document', source: 'source', pr: 'pull request', change: 'change' }[t] ?? 'other';
}

function groupOf(n) {
  const d = n.state.parsed?.data;
  if (!d) return ['unreadable', '.'];
  const dirs = (p) => p.split('/').slice(0, -1).slice(0, 2).join('/') || '.';
  if (d.target_type === 'work') return ['work items', dirs(d.target)];
  if (d.target_type === 'source') return ['ingested sources', '.'];
  const id = n.state.target?.sourceId ?? /^(?:pr:|change:)?([a-z0-9][a-z0-9-]*)/.exec(d.target)?.[1] ?? 'unknown';
  if (d.target_type === 'repo') return [id, dirs(d.target.slice(id.length + 1))];
  return [id, d.target_type === 'pr' ? 'pull requests' : 'branches'];
}

function table(rows) {
  return ['| Note | Target | Owner | Date | State | Not sure |', '| --- | --- | --- | --- | --- | --- |',
    ...rows.map((n) => {
      const d = n.state.parsed?.data;
      return `| [${cell(n.rel)}](${n.rel.split('/').map(encodeURIComponent).join('/')}) | ${cell(d?.target ?? '')} | ${cell(d?.owner ?? '')} | ${cell(d?.date ?? '')} | ${stateWords(n)} | ${n.state.broken ? '' : countUnsure(n.state.parsed.items)} |`;
    })];
}

function groups(notes, level) {
  const byRepo = new Map();
  for (const n of notes) {
    const [repo, dir] = groupOf(n);
    if (!byRepo.has(repo)) byRepo.set(repo, new Map());
    const m = byRepo.get(repo);
    if (!m.has(dir)) m.set(dir, []);
    m.get(dir).push(n);
  }
  const out = [];
  for (const repo of [...byRepo.keys()].sort()) {
    out.push(`${'#'.repeat(level)} ${repo}`, '');
    for (const dir of [...byRepo.get(repo).keys()].sort()) {
      if (dir !== '.') out.push(`${'#'.repeat(level + 1)} ${dir}`, '');
      out.push(...table(byRepo.get(repo).get(dir)), '');
    }
  }
  return out;
}

function topics(notes, lc, level) {
  const rows = [];
  for (const n of notes) {
    if (n.state.broken) continue;
    for (const it of n.state.parsed.items) {
      if (it.outcome === OUTCOME.unsure || it.outcome === OUTCOME.disputed) rows.push({ kind: kindOf(n, lc), it, n });
    }
  }
  const out = [`${'#'.repeat(level)} Topics answered "not sure" or disputed (${rows.length})`, ''];
  if (!rows.length) return [...out, 'None.', ''];
  for (const kind of [...new Set(rows.map((r) => r.kind))].sort()) {
    out.push(`${'#'.repeat(level + 1)} ${kind}`, '');
    for (const r of rows.filter((x) => x.kind === kind)) out.push(`- ${r.it.focus}: "${cell(r.it.question)}" - ${r.it.outcome} ([${cell(r.n.state.parsed.data.target)}](${r.n.rel.split('/').map(encodeURIComponent).join('/')}))`);
    out.push('');
  }
  return out;
}

/** ownership/index.md: one row per note by repo and folder, then the topics people were unsure of. Generated; no score, no totals per person. */
export function renderIndex(listing, { lc }) {
  const mine = listing.notes.filter((n) => n.store === 'workspace');
  const others = listing.notes.filter((n) => n.store !== 'workspace');
  const out = [
    '# Ownership notes', '',
    '<!-- generated by scripts/own.mjs; do not edit by hand -->',
    'Each note is the owner\'s answers to a few questions about something they hand over, with the line each answer rests on. A note shows what the owner answered and where they were unsure; it does not prove they understood it. Run `node scripts/own.mjs index` to regenerate this page.', '',
    `## Notes in this workspace (${mine.length})`, '',
    ...(mine.length ? groups(mine, 3) : ['None.', '']),
    ...topics(mine, lc, 2),
    OTHER_REPOS_HEADING, '',
    'Notes kept in the repository they are about, read from the clones on the machine that generated this page. Another machine may list different ones.', '',
  ];
  const stores = [...new Set([...others.map((n) => n.store), ...listing.notScanned])].sort();
  if (!stores.length) out.push('None.', '');
  for (const id of stores) {
    out.push(`### ${id}`, '');
    const here = others.filter((n) => n.store === id);
    if (listing.notScanned.includes(id)) out.push('Not scanned on this machine: no clone of this repo is registered here.', '');
    else if (!here.length) out.push('None.', '');
    else out.push(...groups(here, 4), ...topics(here, lc, 4));
  }
  return `${out.join('\n').replace(/\n{3,}/g, '\n\n').replace(/\n*$/, '')}\n`;
}

const head = (text) => text.split(`\n${OTHER_REPOS_HEADING}`)[0];

/** Regenerate ownership/index.md (or, with check, say whether the part every machine agrees on is out of date). */
export function writeIndex(ws, { check = false, local, manifest, config } = {}) {
  config ??= loadConfig(ws, { check: false });
  const lc = resolveLifecycle(config);
  const text = renderIndex(listNotes(ws, { local, manifest, clones: !check }), { lc });
  const file = safeJoin(ws, OWN_INDEX);
  const have = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : null;
  if (check) return { stale: have === null || head(have) !== head(text) };
  if (have === text) return { wrote: false };
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text);
  return { wrote: true };
}

// --- lint ------------------------------------------------------------------------------------------------

/**
 * Findings about ownership: notes in this workspace's ownership/, and artifacts that are expected to have one.
 * Only a malformed note, a missing target, a forged signature and a stale index are errors; the rest are warnings.
 */
export function lintOwnership(ws, { config, manifest, local, arts, lc, policy }) {
  const out = [];
  const add = (file, line, level, code, msg) => out.push({ file, line, level, code, msg });
  const listing = listNotes(ws, { local, manifest, clones: false });
  const byNoteRel = new Map();
  for (const n of listing.notes) {
    const rel = `${OWN_DIR}/${n.rel}`;
    byNoteRel.set(rel, n);
    const s = n.state;
    const text = fs.readFileSync(n.file, 'utf8');
    text.split('\n').forEach((l, i) => { for (const [re, what] of SECRET_PATTERNS) if (re.test(l)) add(rel, i + 1, 'error', 'secret', `looks like a ${what}; never copy secrets into an ownership note`); });
    if (s.broken) { add(rel, 1, 'error', 'ownership-schema', `not a valid ownership note: ${s.problems.join('; ')}`); continue; }
    const d = s.parsed.data;
    if (d.target_type === 'work' && rel !== `${OWN_DIR}/${d.target}`) add(rel, 1, 'error', 'ownership-schema', `a note for ${d.target} lives at ownership/${d.target}`);
    if (s.targetMissing) { add(rel, 1, 'error', 'ownership-target-missing', `${s.problems.at(-1) ?? `${d.target} no longer exists`}; the note is about something that is gone or moved`); continue; }
    if (s.signed === 'invalid') add(rel, 1, 'error', 'ownership-signature-invalid', 'the signature does not match this note: it was written by hand or edited after it was signed. Record it again and have the owner sign it');
    else if (s.signed === 'none') add(rel, 1, 'warning', 'ownership-unsigned', `the note is not signed by ${d.owner}; they sign it at a terminal (aik own sign, or aik work approve for a work artifact)`);
    if (s.fresh === 'outdated') add(rel, 1, 'warning', 'ownership-outdated', `lines the note quotes (item ${s.staleItems.join(', ')}) are no longer in ${d.target}; the owner answers again with /aik-own`);
  }

  const idxFile = path.join(ws, OWN_INDEX);
  if (listing.notes.length || fs.existsSync(idxFile)) {
    if (writeIndex(ws, { check: true, local, manifest, config }).stale) add(OWN_INDEX, 1, 'error', 'ownership-index-stale', 'ownership/index.md is out of date; run node scripts/own.mjs index (never edit it by hand)');
  }

  for (const a of arts) {
    if (a.error || !a.data || !lc.kinds[a.kind]) continue;
    if (workState(a.data, a.body).approval !== 'current' || !isExpected(policy, a, lc.kinds[a.kind])) continue;
    const n = byNoteRel.get(`${OWN_DIR}/${a.rel}`);
    const s = n?.state;
    if (!s || s.broken || s.signed !== 'current' || s.fresh !== 'current') {
      add(a.rel, 1, 'warning', 'ownership-expected', `an ownership note is expected for this ${a.kind} (${policy.mode === 'expect' ? 'the team asks for one on every approved artifact' : `tier ${a.data.tier}`}) and there is no current signed one; its owner can run ${inCursor('/aik-own')} ${a.rel}`);
    }
  }
  return out;
}

// --- what is waiting -------------------------------------------------------------------------------------

/** 'none' | 'unsigned' | 'signed' | 'outdated' for the note of a target, with no promise about where it would be written when placement is unknown. */
export function targetNoteState(ws, target, { config, local, manifest } = {}) {
  config ??= loadConfig(ws, { check: false });
  manifest ??= loadManifest(ws, { check: false });
  local ??= loadLocal(ws);
  const place = target.type === 'repo' || target.type === 'change' ? placement(config, local, target.sourceId) : null;
  let loc;
  try { loc = notePath(ws, target, place, local, manifest); } catch { return 'none'; }
  if (!fs.existsSync(loc.abs)) return 'none';
  const s = noteState(ws, loc.abs, { local, manifest });
  if (s.broken) return 'none';
  return s.fresh === 'outdated' ? 'outdated' : s.signed === 'current' ? 'signed' : 'unsigned';
}

// --- resolving what a person typed -----------------------------------------------------------------------

/** { host, owner, name } (lowercase) from a git remote or a manifest location, or null. Credentials are dropped first. */
export function parseRemote(raw) {
  const s = stripCredentials(String(raw ?? '').trim());
  let m = /^git@([^:\s/]+):([^/\s]+)\/([^/\s]+?)(?:\.git)?\/?$/i.exec(s)
    ?? /^(?:https?|ssh|git):\/\/(?:[^@/\s]+@)?([^/:\s]+)(?::\d+)?\/([^/\s]+)\/([^/\s]+?)(?:\.git)?\/?$/i.exec(s)
    ?? /^(github\.com)\/([^/\s]+)\/([^/\s]+?)(?:\.git)?\/?$/i.exec(s);
  return m ? { host: m[1].toLowerCase(), owner: m[2].toLowerCase(), name: m[3].toLowerCase() } : null;
}

/** The registered repo source whose manifest location or clone remote is github.com/<owner>/<name>, or null. */
export function repoForRemote(manifest, local, owner, name) {
  const want = { host: 'github.com', owner: owner.toLowerCase(), name: name.toLowerCase() };
  const same = (r) => r && r.host === want.host && r.owner === want.owner && r.name === want.name;
  for (const s of manifest.sources.filter((x) => x.type === 'repo')) {
    if (same(parseRemote(s.location))) return s.id;
    const root = local?.repo_paths?.[s.id];
    if (root && fs.existsSync(root)) {
      try { if (same(parseRemote(git(['-C', root, 'remote', 'get-url', 'origin']).trim()))) return s.id; } catch { /* no origin */ }
    }
  }
  return null;
}

function normalizeUrl(raw) {
  let u;
  try { u = new URL(raw); } catch { return null; }
  if (u.protocol !== 'https:') return null;
  return `${u.host.toLowerCase()}${u.pathname.replace(/\/+$/, '')}`;
}

/**
 * The ingested source a document URL belongs to: its manifest `location` equals the URL (query string and fragment ignored), or,
 * because the adapters record an exported file's name rather than its address, the URL is written in the source's `note`.
 */
export function sourceForUrl(manifest, url) {
  const want = normalizeUrl(url);
  if (!want) return null;
  for (const s of manifest.sources) {
    if (s.type === 'repo') continue;
    if (s.location && normalizeUrl(s.location) === want) return s.id;
    for (const m of String(s.note ?? '').matchAll(/https:\/\/[^\s)>\]"']+/g)) if (normalizeUrl(m[0]) === want) return s.id;
  }
  return null;
}

/** Markdown documents in dir and up to `depth` levels below it, newest rules: not ownership/, node_modules, dot-folders, left-out lists, index.md. */
export function listDocuments(dir, { depth = 3, limit = MAX_LIST } = {}) {
  const found = [];
  const rec = (abs, rel, level) => {
    for (const ent of fs.readdirSync(abs, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      if (ent.isSymbolicLink()) continue;
      const r = rel ? `${rel}/${ent.name}` : ent.name;
      if (ent.isDirectory()) {
        if (level < depth && !ent.name.startsWith('.') && ent.name !== 'node_modules' && ent.name !== OWN_DIR) rec(path.join(abs, ent.name), r, level + 1);
      } else if (ent.isFile() && ent.name.endsWith('.md') && !LEFT_OUT_RE.test(ent.name) && ent.name !== 'index.md') found.push(r);
    }
  };
  rec(dir, '', 0);
  found.sort();
  return { files: found.slice(0, limit), total: found.length };
}

function titleOfFile(file) {
  try {
    const head8 = fs.readFileSync(file, 'utf8').slice(0, 8192);
    let data = null;
    try { data = splitFrontmatter(head8).data; } catch { data = null; }
    if (typeof data?.title === 'string' && data.title.trim()) return oneLine(data.title).slice(0, 120);
    const h = /^#\s+(.+)$/m.exec(head8);
    if (h) return oneLine(h[1]).slice(0, 120);
  } catch { /* unreadable: fall back to the file name */ }
  return path.basename(file);
}

const ACCEPTED = 'A file or folder path, work/<ID>/<kind>.md, <source-id>:<path>, source:<id>, pr:<source-id>#<number>, a local repo root, a GitHub pull request URL (https://github.com/<owner>/<name>/pull/<n>), a GitHub file URL (https://github.com/<owner>/<name>/blob/<ref>/<path>), or the URL of an ingested document.';

function describe(ws, target, ctx, extra = {}) {
  let title = target.id;
  if (target.type === 'work') title = titleOfFile(path.join(ws, target.rel));
  else if (target.type === 'repo') { try { title = titleOfFile(path.join(cloneRoot(ctx.manifest, ctx.local, target.sourceId), target.rel)); } catch { title = target.rel; } }
  else if (target.type === 'source') title = titleOfFile(path.join(ws, 'sources', 'normalized', `${target.sourceId}.md`));
  else if (target.type === 'pr') title = `pull request #${target.number} of ${target.sourceId}`;
  else if (target.type === 'change') title = `the change on branch ${target.branch} of ${target.sourceId}`;
  return { id: target.id, type: target.type, title, state: targetNoteState(ws, target, ctx), ...extra };
}

function fromUrl(ws, raw, ctx) {
  let u;
  try { u = new URL(raw); } catch { return { problem: `"${raw.slice(0, 80)}" is not a usable address`, hint: ACCEPTED }; }
  if (u.protocol !== 'https:') return { problem: 'only https addresses are accepted', hint: ACCEPTED };
  const segs = [];
  const parts = u.pathname.split('/').slice(1);
  if (parts.length && parts[parts.length - 1] === '') parts.pop();
  for (const part of parts) {
    let d;
    try { d = decodeURIComponent(part); } catch { return { problem: 'the address has a malformed %-escape', hint: ACCEPTED }; }
    if (d === '' || d === '.' || d === '..' || d.includes('/') || d.includes('\\') || CTRL.test(d)) return { problem: 'the address path contains ".." or an unusable part, so it is refused', hint: ACCEPTED };
    segs.push(d);
  }
  const host = u.hostname.toLowerCase();
  if (host === 'github.com' || host === 'www.github.com') {
    const [owner, name, kind, ...rest] = segs;
    if (!owner || !name || !/^[A-Za-z0-9_.-]+$/.test(owner) || !/^[A-Za-z0-9_.-]+$/.test(name) || !['pull', 'blob'].includes(kind)) return { problem: 'this GitHub address is not a pull request or a file', hint: ACCEPTED };
    const id = repoForRemote(ctx.manifest, ctx.local, owner, name);
    if (!id) return { problem: `${owner}/${name} is not a registered repo of this workspace`, hint: `Register it first: ${hint('ingest', `repo <path-to-clone> --id <id>`)}` };
    if (kind === 'pull') {
      if (!NUMBER_RE.test(rest[0] ?? '')) return { problem: 'the pull request address has no number', hint: ACCEPTED };
      return { target: { type: 'pr', id: `pr:${id}#${rest[0]}`, sourceId: id, number: rest[0] } };
    }
    let root;
    try { root = cloneRoot(ctx.manifest, ctx.local, id); } catch (e) { return { problem: e.message, hint: e.hint }; }
    // the ref may itself contain slashes, so try each split of <ref>/<path> against the clone; the ref is never fetched
    for (let k = 1; k < rest.length; k++) {
      const rel = rest.slice(k).join('/');
      try {
        checkRel(rel);
        const file = safeJoin(root, rel);
        if (fs.existsSync(file) && fs.statSync(file).isFile()) return { target: { type: 'repo', id: `${id}:${rel}`, sourceId: id, rel } };
      } catch (e) { if (!(e instanceof OwnError)) return { problem: e.message, hint: ACCEPTED }; }
    }
    return { problem: `that file is not in the clone of "${id}" on this machine`, hint: `Pull or check out the branch it is on in ${root}, then try again. aik reads the local clone and never fetches the ref.` };
  }
  const id = sourceForUrl(ctx.manifest, raw);
  if (!id) return { problem: 'that page is not ingested', hint: `${inCursor('/aik-ingest')} with that URL, then try again` };
  return { target: { type: 'source', id: `source:${id}`, sourceId: id } };
}

/**
 * What the owner typed after /aik-own, mapped to targets that already exist on this machine; no network call.
 * Returns { targets: [{ id, type, title, state }], more, problem, hint }.
 */
export function resolveInput(ws, input, { manifest, local, config, cwd = process.cwd() } = {}) {
  manifest ??= loadManifest(ws, { check: false });
  local ??= loadLocal(ws);
  config ??= loadConfig(ws, { check: false });
  const ctx = { manifest, local, config, cwd };
  const fail = (problem, h = null) => ({ targets: [], more: 0, problem, hint: h });
  const one = (t, extra) => ({ targets: [describe(ws, t, ctx, extra)], more: 0, problem: null, hint: null });
  let s = String(input ?? '').trim();
  if (/^(["']).*\1$/.test(s)) s = s.slice(1, -1).trim();
  if (!s) return fail('nothing to resolve', ACCEPTED);
  try {
    if (/^https?:\/\//i.test(s)) {
      const r = fromUrl(ws, s, ctx);
      if (r.problem) return fail(r.problem, r.hint);
      return one(r.target);
    }
    if (WORK_RE.test(s) || /^(?:source:|pr:|change:)/.test(s) || /^[a-z0-9][a-z0-9-]{0,62}:(?!\/\/)/.test(s)) {
      const t = parseTarget(ws, s, local, { manifest, cwd });
      if (t.type === 'change') return changeResult(ws, t, ctx, one);
      return one(t);
    }
    const abs = existingPath(ws, s, cwd);
    const real = fs.realpathSync(abs);
    if (!fs.statSync(real).isDirectory()) return one(targetOfFile(ws, abs, local, manifest));
    // a registered repo's root: the change on its current branch
    for (const r of manifest.sources.filter((x) => x.type === 'repo')) {
      const root = local?.repo_paths?.[r.id];
      if (root && fs.existsSync(root) && fs.realpathSync(root) === real) {
        const ch = branchChange(real);
        if (ch.problem) return fail(ch.problem, `List its documents instead: give a folder inside it, such as ${path.join(real, 'docs')}`);
        return one({ type: 'change', id: `change:${r.id}@${ch.branch}`, sourceId: r.id, branch: ch.branch }, { head: ch.head, base: ch.base, files: ch.files.length });
      }
    }
    return folderResult(ws, abs, real, ctx);
  } catch (e) {
    if (e instanceof OwnError) return fail(e.message, e.hint);
    throw e;
  }
}

function changeResult(ws, t, ctx, one) {
  let root;
  try { root = cloneRoot(ctx.manifest, ctx.local, t.sourceId); } catch (e) { return { targets: [], more: 0, problem: e.message, hint: e.hint }; }
  const ch = branchChange(root);
  if (ch.problem) return { targets: [], more: 0, problem: ch.problem, hint: null };
  return one({ ...t, branch: ch.branch, id: `change:${t.sourceId}@${ch.branch}` }, { head: ch.head, base: ch.base, files: ch.files.length });
}

function folderResult(ws, abs, real, ctx) {
  const wsReal = fs.realpathSync(ws);
  const inWs = isInside(wsReal, real);
  const rel = inWs ? posix(path.relative(wsReal, real)) : null;
  if (inWs && rel !== '' && rel !== 'work' && !rel.startsWith('work/')) throw new OwnError(`${rel}/ is inside the workspace but outside work/; only work artifacts and files of registered repos get a note in this version`);
  if (!inWs) {
    // fail early, with the register hint, when the folder is in no registered repo
    let inRepo = false;
    for (const s of ctx.manifest.sources.filter((x) => x.type === 'repo')) {
      const root = ctx.local?.repo_paths?.[s.id];
      if (root && fs.existsSync(root) && isInside(fs.realpathSync(root), real)) inRepo = true;
      else if (root && fs.existsSync(root) && isInside(path.resolve(root), abs)) throw new OwnError(`${abs} leaves the clone of "${s.id}" through a symlink`, { code: 'symlink' });
    }
    if (!inRepo) throw notInARegisteredRepo(real);
  }
  const { files, total } = listDocuments(abs);
  const targets = [];
  let skipped = 0;
  for (const f of files) {
    try { targets.push(describe(ws, targetOfFile(ws, path.join(abs, f), ctx.local, ctx.manifest), ctx)); } catch (e) { if (e instanceof OwnError) skipped++; else throw e; }
  }
  if (!targets.length) return { targets: [], more: 0, problem: `no documents found in ${path.relative(ctx.cwd, abs) || '.'}${skipped ? ' that can have a note' : ''}`, hint: 'Give the path of a Markdown document, or a folder that holds some.' };
  return { targets, more: Math.max(0, total - files.length), problem: null, hint: total > files.length ? `${total - files.length} more not listed: give a narrower folder` : null };
}

/** { problem, hint } for an OwnError, for scripts that print one line each. */
export const ownProblem = (e) => ({ problem: e.message, hint: e.hint ?? null });

export { LETTERS };
