// Source adapters: which provider brings each source type in, who chose it, and whether it can be used.
//
// The default for every type is `manual`: export, then `aik ingest folder`. Anything else is a choice somebody made.
// Precedence (first match wins):
//   1. aik.config.yaml `adapters:` with required:true (or adapters_policy.enforce_team on skill/mcp/cli team entries)
//   2. aik.config.yaml `adapters:` without required
//   3. a built-in connector already in .cursor/mcp.json (consented earlier)
//   4. personal: AIK_ADAPTER_<TYPE> then .aik/local.yaml (only where the team did not require one; overrides need --break-glass)
//   5. manual
// A required team provider that does not work on this machine falls back to manual export only (no connector substitute).
// This file only reads, validates, describes and edits that block. It never installs or runs a provider, and nothing in a
// config file or an environment variable can cause an install (see connectors.mjs: only a person confirming does).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { parse } from './yaml-lite.mjs';
import { validate } from './schema.mjs';
import { loadSchema, loadLocal, readYamlFile } from './workspace.mjs';
import { isInside } from './fs-safe.mjs';
import { isManagedPath } from './lock.mjs';
import { SECRET_PATTERNS } from './secrets.mjs';
import { hint } from './cli-hint.mjs';
import { CONNECTORS, connectorsFor } from './connectors.mjs';

/**
 * The adapter keys. `capability` is what a provider must offer (see .aik/adapters/README.md); `nudge` says whether
 * `aik status` points out a detected provider for it. `transcript` on its own means both providers.
 */
export const ADAPTER_KEYS = {
  confluence: { capability: 'docs.fetch', label: 'Confluence', nudge: true },
  onedrive: { capability: 'files.fetch', label: 'OneDrive / SharePoint', nudge: true },
  rally: { capability: 'tickets.get', label: 'Rally', nudge: true },
  'transcript.teams': { capability: 'transcripts.get', label: 'Transcripts (Teams)', nudge: true },
  'transcript.zoom': { capability: 'transcripts.get', label: 'Transcripts (Zoom)', nudge: true },
  'github-pr': { capability: 'code.prs', label: 'GitHub pull requests', nudge: true },
  markdown: { capability: 'files.fetch', label: 'Markdown files', nudge: false },
  pdf: { capability: 'files.fetch', label: 'PDF files', nudge: false },
  repo: { capability: null, label: 'Code repositories', nudge: false },
  'publish-site': { capability: 'site.publish', label: 'Website / GitHub Pages', nudge: true },
};
/** What `aik adapters` always lists; the others appear when somebody has set them. */
export const LISTED_KEYS = ['confluence', 'onedrive', 'rally', 'transcript.teams', 'transcript.zoom', 'github-pr', 'publish-site'];
export const CAPABILITIES = ['docs.fetch', 'docs.search', 'files.fetch', 'transcripts.get', 'tickets.get', 'code.prs', 'site.publish'];
/** Detectable key -> what `set` is told. Both transcript providers share one provider when detected. */
const DETECT_KEYS = ['confluence', 'onedrive', 'rally', 'transcript', 'github-pr', 'publish-site'];

const SKILL_NAME = /^[a-z0-9][a-z0-9-]{0,62}$/;
const WORD = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;

export const envName = (key) => `AIK_ADAPTER_${key.toUpperCase().replace(/[.-]/g, '_')}`;

/** Accepts a key as typed (`transcript.zoom`, `github-pr`) or `transcript`; returns it or throws. */
export function assertKey(key) {
  if (key === 'transcript' || Object.hasOwn(ADAPTER_KEYS, key)) return key;
  throw new Error(`"${key}" is not a source type with adapters. Choose one of: ${[...Object.keys(ADAPTER_KEYS).filter((k) => !k.startsWith('transcript.')), 'transcript', 'transcript.teams', 'transcript.zoom'].sort().join(', ')}`);
}

/** Keys an entry for `key` answers for (a bare `transcript` answers for both providers). */
const keysFor = (key) => (key === 'transcript' ? ['transcript.teams', 'transcript.zoom'] : [key]);
export const capabilityOf = (key) => ADAPTER_KEYS[keysFor(key)[0]].capability;

// ---- the value of one entry ---------------------------------------------------------------------------------------------

const isEntry = (v) => typeof v === 'string' || (v && typeof v === 'object' && !Array.isArray(v) && ('kind' in v || 'use' in v || 'enabled' in v));

/** Schema errors for one entry (empty when it is one of the allowed shapes). */
export function entryErrors(raw) {
  const schema = loadSchema('config');
  return validate(raw, { $ref: '#/definitions/adapter' }, schema, 'adapter');
}

/** A raw entry as the resolver hands it on: { kind: 'manual'|'own'|'skill'|'mcp'|'cli'|'off', ... }. Assumes it passed entryErrors. */
export function normalizeEntry(raw) {
  if (raw === 'manual') return { kind: 'manual' };
  if (raw.use === 'own') return { kind: 'own', todo: raw.todo === true, ...(raw.required === true ? { required: true } : {}), ...(raw.approved_by ? { approved_by: raw.approved_by } : {}) };
  if (raw.enabled === false) return { kind: 'off', ...(raw.approved_by ? { approved_by: raw.approved_by } : {}) };
  const out = { kind: raw.kind, write: raw.write === true };
  for (const f of ['name', 'path', 'server', 'command', 'approved_by', 'required']) if (raw[f] !== undefined) out[f] = raw[f];
  return out;
}

export const isCiEnv = (env = process.env) => env.CI === 'true' || env.CI === '1' || env.GITHUB_ACTIONS === 'true';

/** Team entry is required explicitly or by adapters_policy.enforce_team on a skill/mcp/cli. */
export function entryRequired(raw, config) {
  if (!raw || raw === 'manual' || typeof raw !== 'object') return false;
  if (raw.required === true) return true;
  if (raw.enabled === false || raw.use === 'own') return false;
  if (config?.adapters_policy?.enforce_team && (raw.kind === 'skill' || raw.kind === 'mcp' || raw.kind === 'cli')) return true;
  return false;
}

export function breakGlassValid(bg) {
  return bg && typeof bg === 'object' && typeof bg.approved_by === 'string' && bg.approved_by.length > 0
    && typeof bg.reason === 'string' && bg.reason.length > 0
    && typeof bg.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(bg.date);
}

function teamBlock(ws, warnings) {
  try {
    const cfg = readYamlFile(path.join(ws, 'aik.config.yaml'));
    return { adapters: cfg?.adapters ?? {}, policy: cfg?.adapters_policy, full: cfg };
  } catch (e) { warnings.push(`aik.config.yaml: ${e.message}`); return { adapters: {}, policy: {}, full: {} }; }
}

/** How a provider is written on screen and on the command line: manual, own, off, skill:<name>, mcp:<server>, cli:<command>. */
export const providerLabel = (p) => (p.kind === 'skill' ? `skill:${p.name}` : p.kind === 'mcp' ? `mcp:${p.server}` : p.kind === 'cli' ? `cli:${p.command}` : p.kind);

/** What somebody types after a type: manual | own | off | skill:<name> | mcp:<server> | cli:<command>. Returns the raw entry. */
export function parseValue(text, { skillPath } = {}) {
  const v = String(text ?? '').trim();
  if (v === 'manual') return 'manual';
  if (v === 'own') return { use: 'own', todo: true };
  if (v === 'off') return { enabled: false };
  const m = /^(skill|mcp|cli):(.+)$/.exec(v);
  if (!m) throw new Error(`"${v}" is not a value. Use manual, own, off, skill:<name>, mcp:<server> or cli:<command>.`);
  const [, kind, rest] = m;
  if (kind === 'skill') {
    if (!SKILL_NAME.test(rest)) throw new Error(`"${rest}" is not a skill name (lowercase letters, digits and hyphens).`);
    return { kind: 'skill', name: rest, path: skillPath ?? `adapters/${rest}` };
  }
  if (!WORD.test(rest)) throw new Error(`"${rest}" is not ${kind === 'mcp' ? 'an MCP server name' : 'one program name'} (letters, digits, dots, hyphens and underscores; no spaces or arguments).`);
  return kind === 'mcp' ? { kind: 'mcp', server: rest } : { kind: 'cli', command: rest };
}

// ---- skills and servers a provider can be ----------------------------------------------------------------------------------

/** The `provides:` list of a SKILL.md, read line by line so a description with a colon cannot stop it. */
export function readProvides(skillText) {
  const m = /^---\n([\s\S]*?)\n---/.exec(skillText.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n'));
  if (!m) return [];
  const lines = m[1].split('\n');
  const at = lines.findIndex((l) => /^provides\s*:/.test(l));
  if (at === -1) return [];
  const rest = lines[at].replace(/^provides\s*:/, '').replace(/\s+#.*$/, '').trim();
  let items;
  if (rest) items = rest.replace(/^\[|\]$/g, '').split(',');
  else {
    items = [];
    for (let i = at + 1; i < lines.length && /^\s*(-\s|#|$)/.test(lines[i]); i++) {
      const it = /^\s*-\s+(.*)$/.exec(lines[i]);
      if (it) items.push(it[1].replace(/\s+#.*$/, ''));
    }
  }
  return items.map((s) => s.trim().replace(/^["']|["']$/g, '')).filter(Boolean);
}

export function expandUserPath(p) {
  const s = String(p ?? '').trim();
  if (s.startsWith('~/')) return path.join(os.homedir(), s.slice(2));
  if (s === '~') return os.homedir();
  return path.resolve(s);
}

function checkSkillFile(skillFile, capability) {
  if (!skillFile || !fs.existsSync(skillFile)) return { ok: false, problem: `${skillFile}: not found` };
  if (!fs.statSync(skillFile).isFile()) return { ok: false, problem: `${skillFile}: not a file` };
  const provides = readProvides(fs.readFileSync(skillFile, 'utf8'));
  if (capability && !provides.includes(capability)) {
    return {
      ok: false,
      provides,
      problem: `${skillFile} does not declare "provides: ${capability}" in its frontmatter${provides.length ? ` (it declares: ${provides.join(', ')})` : ''}`,
    };
  }
  return { ok: true, provides, path: skillFile };
}

/** Absolute path to a team publish SKILL.md (workspace adapters/ or explicit path). */
export function resolveTeamSkillPath(ws, provider, capability = 'site.publish') {
  if (provider?.kind !== 'skill') return { ok: false, path: null, problem: 'provider is not a skill' };
  const raw = provider.path ?? `adapters/${provider.name}`;
  if (raw.startsWith('/') || raw.startsWith('~')) {
    const base = expandUserPath(raw);
    const file = base.endsWith('.md') ? base : path.join(base, 'SKILL.md');
    try {
      return checkSkillFile(fs.realpathSync(file), capability);
    } catch {
      return { ok: false, path: null, problem: `${file} does not exist or is not readable` };
    }
  }
  const r = checkSkill(ws, raw.replace(/\\/g, '/').replace(/\/+$/, ''), capability);
  if (!r.ok) return { ok: false, path: null, problem: r.problem, provides: r.provides };
  return { ok: true, path: path.join(ws, raw.replace(/\\/g, '/').replace(/\/+$/, ''), 'SKILL.md'), provides: r.provides };
}

/** { ok, problem?, provides } for a team skill at `rel` (workspace-relative). Never reads outside the workspace. */
export function checkSkill(ws, rel, capability) {
  if (typeof rel !== 'string' || !rel || rel.split(/[\\/]/).includes('..')) return { ok: false, problem: `skill path "${rel}" must be a folder inside the workspace` };
  if (path.isAbsolute(rel)) return { ok: false, problem: `skill path "${rel}" must be a folder inside the workspace (use adapters set --path for an external skill)` };
  const norm = rel.replace(/\\/g, '/').replace(/\/+$/, '');
  if (norm === '.aik' || norm.startsWith('.aik/') || isManagedPath(`${norm}/`)) return { ok: false, problem: `skill path "${rel}" is engine-owned (upgrade overwrites it): put the skill in adapters/<name>/ instead` };
  const abs = path.resolve(ws, norm);
  if (!isInside(ws, abs)) return { ok: false, problem: `skill path "${rel}" leaves the workspace` };
  const file = path.join(abs, 'SKILL.md');
  let real;
  try { real = fs.realpathSync(file); } catch { return { ok: false, problem: `${norm}/SKILL.md does not exist` }; }
  if (!isInside(fs.realpathSync(ws), real)) return { ok: false, problem: `${norm}/SKILL.md resolves outside the workspace` };
  if (!fs.statSync(real).isFile()) return { ok: false, problem: `${norm}/SKILL.md is not a file` };
  const provides = readProvides(fs.readFileSync(real, 'utf8'));
  if (capability && !provides.includes(capability)) return { ok: false, provides, problem: `${norm}/SKILL.md does not declare "provides: ${capability}" in its frontmatter${provides.length ? ` (it declares: ${provides.join(', ')})` : ''}` };
  return { ok: true, provides };
}

/** The directory where this person keeps their own Cursor settings (default ~/.cursor). */
export const cursorHome = (env = process.env) => env.AIK_CURSOR_HOME || path.join(os.homedir(), '.cursor');

/** MCP servers declared in the workspace's .cursor/mcp.json and in the person's own (read only; never written here). */
export function listMcpServers(ws, { env = process.env } = {}) {
  const out = [];
  for (const [where, file] of [['.cursor/mcp.json', path.join(ws, '.cursor', 'mcp.json')], ['~/.cursor/mcp.json', path.join(cursorHome(env), 'mcp.json')]]) {
    let json;
    try { json = JSON.parse(fs.readFileSync(file, 'utf8')); } catch { continue; }
    const servers = json?.mcpServers && typeof json.mcpServers === 'object' ? json.mcpServers : {};
    for (const [name, def] of Object.entries(servers)) out.push({ name, where, def: def && typeof def === 'object' ? def : {} });
  }
  return out;
}

const MCP_HINTS = [
  ['confluence', /atlassian|confluence/i],
  ['onedrive', /ms-?365|microsoft|onedrive|sharepoint/i],
  ['rally', /rally/i],
  ['transcript', /zoom/i],
  ['github-pr', /github/i],
];
const CAPABILITY_KEYS = {
  'docs.fetch': 'confluence',
  'files.fetch': 'onedrive',
  'tickets.get': 'rally',
  'transcripts.get': 'transcript',
  'code.prs': 'github-pr',
  'site.publish': 'publish-site',
};

/** Providers that already exist: [{ key, kind: 'mcp'|'skill', name, where }]. A suggestion only; choosing one is `aik adapters set`. */
export function detectAvailable(ws, { env = process.env } = {}) {
  const found = [];
  for (const s of listMcpServers(ws, { env })) {
    const text = [s.name, s.def.command, ...(Array.isArray(s.def.args) ? s.def.args : []), s.def.url].filter((x) => typeof x === 'string').join(' ');
    for (const [key, re] of MCP_HINTS) if (re.test(text)) found.push({ key, kind: 'mcp', name: s.name, where: s.where });
  }
  for (const dir of ['adapters', '.cursor/skills']) {
    const base = path.join(ws, dir);
    let names = [];
    try { names = fs.readdirSync(base); } catch { continue; }
    for (const name of names.sort()) {
      if (dir === '.cursor/skills' && name.startsWith('aik-')) continue;
      if (!SKILL_NAME.test(name)) continue;
      const rel = `${dir}/${name}`;
      for (const cap of readProvidesSafe(path.join(base, name, 'SKILL.md'))) {
        const key = CAPABILITY_KEYS[cap];
        if (key && checkSkill(ws, rel, cap).ok) found.push({ key, kind: 'skill', name, where: rel, path: rel });
      }
    }
  }
  return found;
}

function readProvidesSafe(file) {
  try { if (fs.lstatSync(file).isSymbolicLink()) return []; return readProvides(fs.readFileSync(file, 'utf8')); } catch { return []; }
}

// ---- the resolver ---------------------------------------------------------------------------------------------------------

export function lookup(block, key) {
  if (!block || typeof block !== 'object') return undefined;
  if (!key.startsWith('transcript.')) return block[key];
  const t = block.transcript;
  if (t === undefined) return undefined;
  if (isEntry(t)) return t;
  return t?.[key.slice('transcript.'.length)];
}

function resolveBuiltinConnector(ws, key, { env = process.env } = {}) {
  const servers = listMcpServers(ws, { env });
  for (const c of connectorsFor(key)) {
    if (servers.some((s) => s.name === c.server)) {
      return {
        key,
        provider: normalizeEntry({ kind: 'mcp', server: c.server }),
        origin: 'connector',
        from: `built-in connector (${c.id})`,
        warnings: [],
      };
    }
  }
  return null;
}

function pickLayer(raw, origin, from, key, ws, env, warnings) {
  const errs = entryErrors(raw);
  if (errs.length) { warnings.push(`${from}: ${key} ignored: ${errs[0].replace(/^adapter: /, '')}`); return null; }
  const provider = normalizeEntry(raw);
  const st = providerStatus(ws, key, provider, { env });
  return { key, provider, origin, from, warnings, status: st };
}

/**
 * Who provides `key`, and where that was decided (see precedence at top of file).
 * -> { key, provider, origin, from, warnings[], required?, break_glass? }
 */
export function resolveAdapter(ws, key, { env = process.env, config, local } = {}) {
  assertKey(key);
  const warnings = [];
  local ??= loadLocalSafe(ws, warnings);
  const teamCfg = config ? { adapters: config?.adapters ?? config, policy: config?.adapters_policy, full: config } : teamBlock(ws, warnings);
  const adapters = typeof teamCfg.adapters === 'object' && !Array.isArray(teamCfg.adapters) ? teamCfg.adapters : teamCfg.adapters;
  const policy = teamCfg.policy ?? teamCfg.full?.adapters_policy;
  const cfgForReq = { adapters_policy: policy };
  const tv = lookup(adapters, key);
  const teamPick = tv !== undefined ? pickLayer(tv, 'team', 'aik.config.yaml', key, ws, env, warnings) : null;
  const teamRequired = tv !== undefined && entryErrors(tv).length === 0 && entryRequired(tv, cfgForReq);
  const bg = local.break_glass?.[key] ?? local.break_glass?.[key.replace('.', '_')];
  const localPick = lookup(local.adapters, key);
  if (teamRequired && breakGlassValid(bg) && localPick !== undefined) {
    const bgLayer = pickLayer(localPick, 'personal', '.aik/local.yaml', key, ws, env, warnings);
    if (bgLayer) return { ...bgLayer, required: true, break_glass: bg, warnings };
  }

  if (teamRequired && teamPick) {
    if (teamPick.status.level === 'warn' || (teamPick.provider.kind === 'own' && teamPick.provider.todo)) {
      warnings.push(`${key}: required team provider is not usable here; manual export only (no connector substitute)`);
      return { key, provider: { kind: 'manual' }, origin: 'default', from: 'manual export (required team provider unusable)', warnings, required: true };
    }
    return { ...teamPick, required: true, warnings };
  }
  if (teamPick && !teamRequired) return { ...teamPick, warnings };

  const built = resolveBuiltinConnector(ws, key, { env });
  if (built) return built;

  const personalLayers = [];
  const names = key.startsWith('transcript.') ? [envName(key), envName('transcript')] : [envName(key)];
  for (const n of names) if (env[n] !== undefined && env[n] !== '') {
    let raw;
    try { raw = parseValue(env[n]); } catch (e) { warnings.push(`${n}: ${e.message}`); continue; }
    personalLayers.push({ raw, from: `environment ${n}` });
  }
  const lv = lookup(local.adapters, key);
  if (lv !== undefined) personalLayers.push({ raw: lv, from: '.aik/local.yaml' });

  for (const l of personalLayers) {
    const pick = pickLayer(l.raw, 'personal', l.from, key, ws, env, warnings);
    if (!pick) continue;
    if (teamRequired && !breakGlassValid(bg)) { // bg computed above for break-glass personal override
      warnings.push(`personal ${l.from} ignored: team requires ${key} (use aik adapters set --personal --break-glass … to override)`);
      continue;
    }
    return { ...pick, ...(breakGlassValid(bg) ? { break_glass: bg } : {}), warnings };
  }

  if (teamPick) return { ...teamPick, warnings };
  return { key, provider: { kind: 'manual' }, origin: 'default', from: 'engine default', warnings };
}

function loadLocalSafe(ws, warnings) {
  try { return loadLocal(ws); } catch (e) { warnings.push(`.aik/local.yaml: ${e.message}`); return { adapters: {} }; }
}

function loadConfigAdaptersSafe(ws, warnings) {
  try { return readYamlFile(path.join(ws, 'aik.config.yaml'))?.adapters ?? {}; } catch (e) { warnings.push(`aik.config.yaml: ${e.message}`); return {}; }
}

/** Is a command on PATH? (no shell: PATH is searched directly) */
export function onPath(command, env = process.env) {
  for (const dir of String(env.PATH ?? '').split(path.delimiter)) {
    if (!dir) continue;
    try { fs.accessSync(path.join(dir, command), fs.constants.X_OK); return true; } catch { /* next */ }
  }
  return false;
}

/** { level: 'ok'|'todo'|'warn'|'info', text } - what a person should know about this provider right now. */
export function providerStatus(ws, key, provider, { env = process.env } = {}) {
  const cap = capabilityOf(key);
  switch (provider.kind) {
    case 'manual':
      return key === 'publish-site'
        ? { level: 'info', text: "aik's Docusaurus publisher (aik adapters set publish-site skill:<name> to hand off to your team)" }
        : { level: 'info', text: 'export the files, then aik ingest folder' };
    case 'off': return { level: 'info', text: 'switched off' };
    case 'own': return provider.todo
      ? { level: 'todo', text: `TODO: your team plans its own adapter (skill under adapters/, then ${hint('adapters', 'set <type> skill:<name>')}); until then, manual` }
      : { level: 'info', text: 'your team supplies its own; until it is set, manual' };
    case 'skill': {
      const r = resolveTeamSkillPath(ws, provider, cap);
      return r.ok ? { level: 'ok', text: `skill ${provider.name} (${r.path})${provider.write ? ' - WRITE enabled' : ''}` } : { level: 'warn', text: r.problem };
    }
    case 'mcp': {
      const have = listMcpServers(ws, { env }).find((s) => s.name === provider.server);
      return have ? { level: 'ok', text: `MCP server ${provider.server} (${have.where})${provider.write ? ' - WRITE enabled' : ''}` } : { level: 'warn', text: `MCP server "${provider.server}" is not in .cursor/mcp.json or ~/.cursor/mcp.json on this machine; each person sets up their own (${hint('adapters')})` };
    }
    case 'cli': return onPath(provider.command, env) ? { level: 'ok', text: `command ${provider.command}${provider.write ? ' - WRITE enabled' : ''}` } : { level: 'warn', text: `command "${provider.command}" is not on PATH` };
    default: return { level: 'warn', text: `unknown provider ${provider.kind}` };
  }
}

/**
 * Everything `aik adapters` and `aik status` show: one row per listed key (and any other that has been set), plus nudges
 * for a detected provider the person has not chosen. A nudge never changes anything.
 */
export function describeAdapters(ws, { env = process.env } = {}) {
  const warnings = [];
  const local = loadLocalSafe(ws, warnings);
  let config;
  try { config = readYamlFile(path.join(ws, 'aik.config.yaml')); } catch (e) { warnings.push(`aik.config.yaml: ${e.message}`); config = {}; }
  const rows = [];
  for (const key of Object.keys(ADAPTER_KEYS)) {
    const r = resolveAdapter(ws, key, { env, config, local });
    if (!LISTED_KEYS.includes(key) && r.origin === 'default') continue;
    rows.push({ ...r, status: providerStatus(ws, key, r.provider, { env }) });
    warnings.push(...r.warnings);
  }
  const detected = detectAvailable(ws, { env });
  const nudges = [];
  for (const key of DETECT_KEYS) {
    const mine = keysFor(key).map((k) => rows.find((r) => r.key === k)).filter(Boolean);
    if (!mine.length || !mine.every((r) => r.provider.kind === 'manual')) continue;
    const hit = detected.find((d) => d.key === key);
    if (hit) nudges.push({ key, ...hit, command: hint('adapters', `set ${key} ${hit.kind}:${hit.name}`) });
  }
  return { rows, nudges, warnings: [...new Set(warnings)] };
}

// ---- secrets ------------------------------------------------------------------------------------------------------------

const PATTERN_LABELS = new Set(SECRET_PATTERNS.map((p) => p[1]));
const SECRET_KEY = /(token|secret|passw(or)?d|api[-_]?key|authorization|credential|private[-_]?key)/i;
const REFERENCE = /^\$\{(env|input):[A-Za-z_][A-Za-z0-9_]*\}$/;
const ARG_WITH_SECRET = /^--?[A-Za-z-]*(token|secret|password|api-?key)[A-Za-z-]*=(.+)$/i;

/** Why a string looks like a secret, or null. `key` is the name it is stored under, if any. */
export function secretReason(value, key = '') {
  if (typeof value !== 'string' || value === '') return null;
  for (const [re, label] of SECRET_PATTERNS) if (re.test(value)) return label;
  if (/\b(?:Bearer|Basic)\s+[A-Za-z0-9._~+/=-]{8,}/.test(value)) return 'authorization header value';
  if (/[?&](?:token|access_token|api_?key|key|secret|password)=(?!\$\{)[^&\s]+/i.test(value)) return 'credential in a URL query';
  const arg = ARG_WITH_SECRET.exec(value);
  if (arg && !REFERENCE.test(arg[2])) return 'credential passed as a command-line argument';
  if (key && SECRET_KEY.test(key) && !REFERENCE.test(value)) return `literal value for "${key}" (use a \${env:NAME} reference instead)`;
  if (/^[A-Za-z0-9_+/=-]{40,}$/.test(value) && !REFERENCE.test(value)) return 'long opaque string that looks like a key';
  return null;
}

/** Walk a parsed YAML/JSON value; returns [{ at, why }] for every string that looks like a secret. */
export function findSecrets(value, at = '', key = '') {
  const out = [];
  if (typeof value === 'string') { const why = secretReason(value, key); if (why) out.push({ at: at || '(value)', why }); }
  else if (Array.isArray(value)) value.forEach((v, i) => out.push(...findSecrets(v, `${at}[${i}]`, key)));
  else if (value && typeof value === 'object') for (const [k, v] of Object.entries(value)) out.push(...findSecrets(v, at ? `${at}.${k}` : k, k));
  return out;
}

// ---- editing the adapters: block (and only that) -----------------------------------------------------------------------------

const hasContent = (l) => l.trim() !== '' && !/^\s*#/.test(l);

/** [start, end) of the top-level `adapters:` block (the key line, then its indented and blank lines; a comment at column 0 belongs to whatever follows), or null. */
function blockRange(lines) {
  const start = lines.findIndex((l) => /^adapters\s*:/.test(l));
  if (start === -1) return null;
  let end = start + 1;
  while (end < lines.length && (lines[end] === '' || /^\s/.test(lines[end]))) end++;
  while (end > start + 1 && lines[end - 1] === '') end--;
  return [start, end];
}

const scalar = (s) => (/^[A-Za-z0-9_./@-]+$/.test(s) && !/^(true|false|null|yes|no|on|off|~)$/i.test(s) && !/^-?\d+(\.\d+)?$/.test(s) ? s : JSON.stringify(s));
const flow = (o) => `{ ${Object.entries(o).map(([k, v]) => `${k}: ${typeof v === 'string' ? scalar(v) : String(v)}`).join(', ')} }`;
const render = (v) => (typeof v === 'string' ? scalar(v) : flow(v));

function renderTop(key, value) {
  if (isEntry(value)) return [`  ${key}: ${render(value)}`];
  return [`  ${key}:`, ...Object.entries(value).map(([k, v]) => `    ${k}: ${render(v)}`)];
}

/** The text of a nested object after setting (entry) or deleting (null) `key`. `top` is the current value of the top-level key. */
function withKey(top, key, entry) {
  if (!key.startsWith('transcript.')) return entry;
  const sub = key.slice('transcript.'.length);
  let cur = top;
  if (cur === undefined || cur === null) cur = {};
  else if (isEntry(cur)) cur = { teams: cur, zoom: cur }; // one entry for both providers, now split so one can change
  const next = { ...cur };
  if (entry === null) delete next[sub]; else next[sub] = entry;
  return Object.keys(next).length ? next : null;
}

/**
 * Set (entry) or delete (null) one key in the `adapters:` block of aik.config.yaml text. Every other line, comments included,
 * is returned as it was. Throws when the block is written in a form this does not rewrite safely (flow style).
 */
export function editAdaptersBlock(text, key, entry) {
  assertKey(key);
  const top = key.startsWith('transcript') ? 'transcript' : key;
  const lines = text.split('\n');
  const range = blockRange(lines);
  if (!range) {
    if (entry === null) return text;
    const value = withKey(undefined, key, entry);
    return `${text.replace(/\n*$/, '\n')}\nadapters:\n${renderTop(top, value).join('\n')}\n`;
  }
  const [start, end] = range;
  const head = lines[start].replace(/\s+#.*$/, '');
  if (!/^adapters\s*:\s*(\{\s*\})?\s*$/.test(head)) throw new Error('the adapters: block in aik.config.yaml is not written one entry per line; rewrite it that way (or delete it) and run this again');
  const body = lines.slice(start + 1, end);
  // find the entry for `top`
  const at = body.findIndex((l) => new RegExp(`^  ${top.replace(/-/g, '\\-')}\\s*:`).test(l));
  let current;
  let span = [at, at];
  if (at !== -1) {
    let stop = at + 1;
    while (stop < body.length && body[stop].trim() !== '' && /^ {3,}/.test(body[stop])) stop++;
    span = [at, stop];
    try { current = parse(['adapters:', ...body.slice(at, stop)].join('\n'), { numbers: false })?.adapters?.[top]; } catch (e) { throw new Error(`could not read ${top} in the adapters: block: ${e.message}`); }
  }
  const value = withKey(current, key, entry);
  let nextBody;
  if (value === null || value === undefined) {
    nextBody = at === -1 ? body : [...body.slice(0, span[0]), ...body.slice(span[1])];
  } else if (at === -1) {
    let last = body.length;
    while (last > 0 && body[last - 1].trim() === '') last--;
    nextBody = [...body.slice(0, last), ...renderTop(top, value), ...body.slice(last)];
  } else {
    nextBody = [...body.slice(0, span[0]), ...renderTop(top, value), ...body.slice(span[1])];
  }
  const keepHeader = nextBody.some(hasContent) || nextBody.some((l) => /^\s*#/.test(l));
  const newBlock = nextBody.some(hasContent) ? [`adapters:`, ...nextBody] : keepHeader ? ['adapters: {}', ...nextBody] : [];
  return [...lines.slice(0, start), ...newBlock, ...lines.slice(end)].join('\n');
}

/** The same edit for a plain object (the `adapters` map of .aik/local.yaml). */
export function editAdaptersObject(obj, key, entry) {
  const next = { ...(obj ?? {}) };
  const top = key.startsWith('transcript') ? 'transcript' : key;
  const value = withKey(next[top], key, entry);
  if (value === null || value === undefined) delete next[top]; else next[top] = value;
  return next;
}

// ---- what `aik lint` checks -----------------------------------------------------------------------------------------------

/**
 * Findings for lint-kb: secret-looking values in the adapters block of aik.config.yaml and anywhere in .cursor/mcp.json
 * (both can be committed), and a team skill whose path is engine-owned, outside the workspace, missing or without `provides:`.
 * -> [{ file, line, level, code, msg }]
 */
export function adapterFindings(ws, config) {
  const out = [];
  const add = (file, line, level, code, msg) => out.push({ file, line, level, code, msg });
  const cfgText = fs.readFileSync(path.join(ws, 'aik.config.yaml'), 'utf8');
  const lines = cfgText.split('\n');
  const range = blockRange(lines);
  const seen = new Set();
  if (range) {
    for (let i = range[0]; i < range[1]; i++) {
      for (const [re, why] of SECRET_PATTERNS) if (re.test(lines[i])) { add('aik.config.yaml', i + 1, 'error', 'adapter-secret', `the adapters block holds a secret-looking value (${why}). Config is committed: keep credentials in your environment and name them with \${env:NAME} in .cursor/mcp.json`); seen.add(i); }
    }
    for (const { at, why } of findSecrets(config.adapters ?? {}, 'adapters')) {
      if (seen.size && PATTERN_LABELS.has(why)) continue; // the line scan above already named it
      const leaf = at.split('.').pop();
      const i = lines.findIndex((l, n) => n >= range[0] && n < range[1] && !seen.has(n) && new RegExp(`\\b${leaf.replace(/\[\d+\]$/, '').replace(/[-/\\^$*+?.()|[\]{}]/g, '\\$&')}\\b`).test(l));
      add('aik.config.yaml', (i === -1 ? range[0] : i) + 1, 'error', 'adapter-secret', `${at}: ${why}. Config is committed: keep credentials in your environment, never in the adapters block`);
    }
  }
  const mcp = path.join(ws, '.cursor', 'mcp.json');
  if (fs.existsSync(mcp)) {
    const text = fs.readFileSync(mcp, 'utf8');
    text.split('\n').forEach((l, i) => { for (const [re, why] of SECRET_PATTERNS) if (re.test(l)) add('.cursor/mcp.json', i + 1, 'error', 'mcp-secret', `holds a secret-looking value (${why}). Use a \${env:NAME} reference and set the variable in your own environment`); });
    let json = null;
    try { json = JSON.parse(text); } catch (e) { add('.cursor/mcp.json', 1, 'warning', 'mcp-json-invalid', `is not valid JSON (${e.message}); secrets in it could not be checked structurally`); }
    const named = out.some((f) => f.code === 'mcp-secret');
    for (const { at, why } of findSecrets(json?.mcpServers ?? {}, 'mcpServers')) if (!(named && PATTERN_LABELS.has(why))) add('.cursor/mcp.json', 1, 'error', 'mcp-secret', `${at}: ${why}. Use a \${env:NAME} reference and set the variable in your own environment`);
  }
  const block = config.adapters ?? {};
  const flat = [];
  for (const [k, v] of Object.entries(block)) {
    if (k === 'transcript' && !isEntry(v)) for (const [p, pv] of Object.entries(v ?? {})) flat.push([`transcript.${p}`, pv]);
    else flat.push([k, v]);
  }
  for (const [key, v] of flat) {
    if (!v || typeof v !== 'object' || v.kind !== 'skill') continue;
    const r = checkSkill(ws, v.path, capabilityOf(key));
    if (r.ok) continue;
    const engineOwned = /engine-owned|leaves the workspace|inside the workspace/.test(r.problem);
    add('aik.config.yaml', (range?.[0] ?? 0) + 1, engineOwned ? 'error' : 'warning', engineOwned ? 'adapter-skill-path' : 'adapter-skill', `adapters.${key}: ${r.problem}`);
  }
  let local = { adapters: {}, break_glass: {} };
  try { local = loadLocal(ws); } catch { /* unreadable */ }
  const cfgPol = config.adapters_policy;
  for (const [key, v] of flat) {
    if (!entryRequired(v, { adapters_policy: cfgPol })) continue;
    const envN = envName(key);
    const hasEnv = process.env[envN] !== undefined && process.env[envN] !== '';
    const hasLocal = lookup(local.adapters, key) !== undefined;
    const bg = local.break_glass?.[key] ?? local.break_glass?.[key.replace('.', '_')];
    if ((hasEnv || hasLocal) && !breakGlassValid(bg)) {
      add('.aik/local.yaml', 1, 'error', 'adapter-override', `adapters.${key} is required by the team but a personal override is set without break_glass (approved_by, reason, date)`);
    }
  }
  return out;
}
