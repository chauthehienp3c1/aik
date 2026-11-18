#!/usr/bin/env node
// Which provider brings each source type in: show it, change it, or put it back to manual.
// It edits only the `adapters:` block of aik.config.yaml (or, with --personal, of .aik/local.yaml) and, for a built-in
// connector, the one entry aik wrote into .cursor/mcp.json. It fetches nothing and runs no provider.
import fs from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { loadConfig, loadLocal, saveLocal, resolveWorkspace } from './lib/workspace.mjs';
import { isMain, today } from './lib/fs-safe.mjs';
import { cliUsage, hint } from './lib/cli-hint.mjs';
import { lockOrExit, lockWorkspace } from './lib/workspace-lock.mjs';
import {
  ADAPTER_KEYS, assertKey, capabilityOf, entryErrors, normalizeEntry, parseValue, providerLabel, checkSkill, listMcpServers, onPath,
  describeAdapters, resolveAdapter, editAdaptersBlock, editAdaptersObject, entryRequired, isCiEnv, lookup,
} from './lib/adapters.mjs';
import { discoverRepos, writeDiscover, renderDiscoverReport, applyDiscoverSkill } from './lib/adapter-discover.mjs';
import {
  CONNECTORS, connectorById, connectorsFor, disclosure, confirmConnector, installConnector, uninstallConnector, installPolicyNever, POLICY_MESSAGE, canPrompt,
} from './lib/connectors.mjs';

const USAGE = cliUsage(`Usage:
  node scripts/adapters.mjs [list] [--json]
  node scripts/adapters.mjs set <type> <value> [--personal] [--path <dir>] [--approved-by "<name>"] [--yes-install <type>]
  node scripts/adapters.mjs remove <type> [--personal]
  node scripts/adapters.mjs discover [--repos p1,p2]
  node scripts/adapters.mjs apply-discover <key> [--from <suggestion-index>]

<type>   confluence, onedrive, rally, github-pr, publish-site, transcript (or transcript.teams, transcript.zoom), markdown, pdf, repo
<value>  manual               export the files, then ingest them (the default; nothing to set up)
         own                  your team will supply its own adapter later (a reminder shows until it does)
         skill:<name>         a skill of your team's in adapters/<name>/ whose SKILL.md says "provides: <capability>" (--path for another folder)
         mcp:<server>         an MCP server already set up in .cursor/mcp.json
         cli:<command>        one program on PATH
         off                  switched off
         connector:<id>       set up a built-in connector after you confirm it (ids: ${CONNECTORS.map((c) => c.id).join(', ')})

list shows the provider of each type, who chose it (default, team or personal) and what is wrong with it, if anything.
set and remove change the team's aik.config.yaml (open a pull request); --personal changes only .aik/local.yaml (this machine).
Nothing is ever set up without a yes to that one connector; AIK_INSTALL_POLICY=never turns every set-up off.
Details: .aik/adapters/README.md. Exit status: 0 ok, 1 error or refused.`);

/** The table `aik adapters` prints. */
export function renderList(ws, { env = process.env } = {}) {
  const { rows, nudges, warnings } = describeAdapters(ws, { env });
  const w = (f) => Math.max(...rows.map((r) => f(r).length));
  const kw = Math.max(6, w((r) => r.key));
  const pw = Math.max(8, w((r) => providerLabel(r.provider)));
  const L = [`${'Source'.padEnd(kw)}  ${'Provider'.padEnd(pw)}  ${'Origin'.padEnd(8)}  Status`];
  for (const r of rows) L.push(`${r.key.padEnd(kw)}  ${providerLabel(r.provider).padEnd(pw)}  ${r.origin.padEnd(8)}  ${r.status.text}`);
  const todo = rows.filter((r) => r.status.level === 'todo');
  if (todo.length) L.push('', ...todo.map((r) => `Reminder: ${r.key} is waiting for your team's own adapter. Add the skill under adapters/, then: ${hint('adapters', `set ${r.key} skill:<name>`)}`));
  const can = rows.filter((r) => r.provider.kind === 'manual' && connectorsFor(r.key).length);
  if (can.length) L.push('', installPolicyNever(env) ? POLICY_MESSAGE : 'Can be connected automatically, only if you confirm each one (details are shown first):', ...(installPolicyNever(env) ? [] : can.map((r) => `  ${hint('adapters', `set ${r.key} connector:${connectorsFor(r.key)[0].id}`)}`)));
  if (nudges.length) L.push('', 'Already on this machine (nothing changes unless you choose it):', ...nudges.map((n) => `  ${n.key}: ${n.kind} "${n.name}" (${n.where}) -> ${n.command}`));
  if (warnings.length) L.push('', ...warnings.map((x) => `warning: ${x}`));
  return L.join('\n');
}

const configFile = (ws) => path.join(ws, 'aik.config.yaml');

function writeTeam(ws, key, entry) {
  const file = configFile(ws);
  const before = fs.readFileSync(file, 'utf8');
  fs.writeFileSync(file, editAdaptersBlock(before, key, entry));
  try { loadConfig(ws); } catch (e) { fs.writeFileSync(file, before); throw new Error(`that edit would leave aik.config.yaml invalid, so it was not made: ${e.message}`); }
}

function writePersonal(ws, key, entry) {
  const local = loadLocal(ws);
  local.adapters = editAdaptersObject(local.adapters, key, entry);
  saveLocal(ws, local);
}

/**
 * Set the provider for one type. `confirm` is how a built-in connector gets its yes: yesInstall (types named on the command line)
 * or an interactive answer. -> { changed, lines[] }
 */
export async function setAdapter(ws, keyArg, valueArg, opts = {}) {
  let release = () => {};
  try {
    return await applyAdapter(ws, keyArg, valueArg, {
      ...opts,
      lock: () => { release = lockWorkspace(ws, 'adapters set'); },
    });
  } finally {
    release();
  }
}

/** The shown state of one type: what a person confirmed is checked against it again once the lock is held. */
const adapterState = (ws, key, env) => { const r = resolveAdapter(ws, key, { env }); return JSON.stringify({ provider: r.provider, origin: r.origin, from: r.from }); };

async function applyAdapter(ws, keyArg, valueArg, { personal = false, skillPath, approvedBy, yesInstall = [], breakGlass, reason, env = process.env, ask, out = () => {}, interactive = canPrompt(), lock }) {
  const key = assertKey(keyArg);
  const lines = [];
  let entry;
  const shownAt = adapterState(ws, key, env);
  // The workspace write lock is taken after the person has said yes (a prompt can wait for a long time), and what they were shown is checked again.
  const takeLock = () => {
    lock();
    if (adapterState(ws, key, env) !== shownAt) throw new Error(`the ${key} setting changed while you were deciding (someone else set it), so nothing was changed. Look at it again with \`aik adapters\` and run this again.`);
  };
  const m = /^connector:(.+)$/.exec(String(valueArg ?? '').trim());
  if (m) {
    const c = connectorById(m[1]);
    if (!c) throw new Error(`"${m[1]}" is not a built-in connector. They are: ${CONNECTORS.map((x) => x.id).join(', ')}`);
    if (c.key !== key) throw new Error(`${c.id} is for ${c.key}, not ${key}`);
    if (installPolicyNever(env)) throw new Error(POLICY_MESSAGE);
    let answer;
    if (yesInstall.includes(key)) { out(disclosure(c)); answer = 'yes'; }
    else if (interactive) answer = await confirmConnector(c, { ask, out });
    else throw new Error(`setting up ${c.name} needs your confirmation. Run this in a terminal and answer the question, or name the type explicitly: --yes-install ${key}. (A config file cannot confirm it for you.)`);
    if (answer === 'no') return { changed: false, lines: ['Nothing was set up and nothing changed.'] };
    takeLock();
    if (answer === 'own') entry = { use: 'own', todo: true };
    else {
      const r = installConnector(ws, c, { env });
      lines.push(r.status === 'added' ? `Added "${c.server}" to .cursor/mcp.json (this workspace only, git-ignored).` : `"${c.server}" was already in .cursor/mcp.json; it was left as it is.`);
      if (r.note) lines.push(r.note);
      if (c.entry().env && Object.values(c.entry().env).some((v) => v.startsWith('${env:'))) lines.push(`Set the variables named under "Secrets" yourself, in your own environment; aik never writes them anywhere.`);
      entry = { kind: 'mcp', server: c.server };
    }
  } else { takeLock(); entry = parseValue(valueArg, { skillPath }); }
  if (approvedBy !== undefined) {
    if (typeof entry === 'string') throw new Error('--approved-by goes with a skill, mcp, cli, own or off value');
    entry = { ...entry, approved_by: approvedBy };
  }
  const errs = entryErrors(entry);
  if (errs.length) throw new Error(errs[0].replace(/^adapter: /, ''));
  const cap = capabilityOf(key);
  if (typeof entry === 'object' && entry.kind && !cap) throw new Error(`${ADAPTER_KEYS[key].label} has no automatic provider: only manual, own or off.`);
  if (entry.kind === 'skill') {
    const r = checkSkill(ws, entry.path, cap);
    if (!r.ok) throw new Error(`${r.problem}. A skill for ${key} must say "provides: ${cap}" in its SKILL.md frontmatter (see .aik/adapters/README.md).`);
  }
  if (entry.kind === 'mcp' && !listMcpServers(ws, { env }).some((s) => s.name === entry.server)) lines.push(`note: "${entry.server}" is not in .cursor/mcp.json or ~/.cursor/mcp.json on this machine yet; the setting is saved, but it cannot be used until it is.`);
  if (entry.kind === 'cli' && !onPath(entry.command, env)) lines.push(`note: "${entry.command}" is not on PATH here.`);
  if (entry.write === true) lines.push('note: this provider is allowed to write. The contract is read-only unless write: true; keep it off unless you mean it.');

  if (personal) {
    const cfg = loadConfig(ws, { check: false });
    const tv = lookup(cfg.adapters, key);
    const req = tv !== undefined && entryErrors(tv).length === 0 && entryRequired(tv, cfg);
    if (req) {
      if (isCiEnv(env)) throw new Error('personal adapter overrides are refused in CI when the team requires this type');
      if (!breakGlass || !approvedBy || !reason) throw new Error(`${key} is required by the team: use --personal --break-glass with --approved-by and --reason (logged in .aik/local.yaml)`);
      const local = loadLocal(ws);
      local.break_glass = { ...(local.break_glass ?? {}), [key]: { approved_by: approvedBy, reason, date: today() } };
      saveLocal(ws, local);
      lines.push(`break-glass recorded for ${key} (approved_by: ${approvedBy})`);
    }
    writePersonal(ws, key, entry);
    lines.push(`Saved for you only (.aik/local.yaml, git-ignored): ${key} = ${providerLabel(normalizeEntry(entry))}.`);
  }
  else {
    const teamEntry = entry === 'manual' ? null : entry; // the default is not written down
    writeTeam(ws, key, teamEntry);
    lines.push(teamEntry === null ? `${key} is manual again: the entry was removed from aik.config.yaml.` : `Saved in aik.config.yaml (the team's file): ${key}. Open a pull request for it.`);
    const mine = resolveAdapter(ws, key, { env });
    if (mine.origin === 'personal' && !mine.required) lines.push(`note: your own setting (${mine.from}) still wins on this machine when the team does not require this type.`);
  }
  return { changed: true, lines };
}

/** Put one type back to manual (default) and take out the connector entry aik wrote for it, if nothing else uses it. */
export function removeAdapter(ws, keyArg, { personal = false, env = process.env } = {}) {
  const key = assertKey(keyArg);
  const lines = [];
  if (personal) writePersonal(ws, key, null); else writeTeam(ws, key, null);
  lines.push(personal ? `Removed your own setting for ${key} (.aik/local.yaml).` : `Removed ${key} from aik.config.yaml (it is manual again for the team). Open a pull request for it.`);
  const after = resolveAdapter(ws, key, { env });
  if (after.provider.kind !== 'manual') lines.push(`note: ${key} is still ${providerLabel(after.provider)} on this machine, from ${after.from}.`);
  const keys = key === 'transcript' ? [] : [key];
  for (const k of keys) {
    const keep = after.provider.kind === 'mcp' && (after.origin === 'connector' || after.origin === 'personal');
    const u = uninstallConnector(ws, k, { keep });
    if (u.removed) lines.push(`Removed the "${u.server}" entry aik had added to .cursor/mcp.json.`);
    else if (u.note) lines.push(`note: ${u.note}`);
    else if (after.provider.kind === 'mcp' && after.provider.server) {
      lines.push(`The "${after.provider.server}" connector stays in .cursor/mcp.json because ${after.from} still uses it.`);
    }
  }
  return { changed: true, lines };
}

async function main() {
  let args;
  try {
    args = parseArgs({ options: { workspace: { type: 'string' }, json: { type: 'boolean' }, personal: { type: 'boolean' }, 'break-glass': { type: 'boolean' }, reason: { type: 'string' }, path: { type: 'string' }, 'approved-by': { type: 'string' }, repos: { type: 'string' }, from: { type: 'string' }, 'yes-install': { type: 'string', multiple: true }, help: { type: 'boolean' } }, allowPositionals: true, strict: true });
  } catch (e) { console.error(`${e.message}\n\n${USAGE}`); process.exit(1); }
  const { values, positionals } = args;
  if (values.help) { console.log(USAGE); return; }
  const ws = resolveWorkspace(values.workspace);
  const [cmd = 'list', ...rest] = positionals;
  if (cmd === 'remove') lockOrExit(ws, 'adapters remove'); // set locks only after the person has confirmed
  if (cmd === 'list') {
    if (rest.length) { console.error(USAGE); process.exit(1); }
    if (values.json) { console.log(JSON.stringify(describeAdapters(ws), null, 2)); return; }
    console.log(renderList(ws));
    return;
  }
  if (cmd === 'discover') {
    const repos = (values.repos ?? '').split(',').map((s) => s.trim()).filter(Boolean);
    const roots = repos.length ? repos : [ws, path.dirname(ws)];
    const suggestions = discoverRepos(roots);
    writeDiscover(ws, suggestions, { scanned: roots });
    console.log(renderDiscoverReport(suggestions));
    return;
  }
  if (cmd === 'apply-discover') {
    lockOrExit(ws, 'adapters apply-discover');
    if (!rest.length) { console.error(`apply-discover takes <key>.\n\n${USAGE}`); process.exit(1); }
    const file = path.join(ws, '.aik', 'discover', 'suggestions.yaml');
    const { parse } = await import('./lib/yaml-lite.mjs');
    const bag = parse(fs.readFileSync(file, 'utf8'));
    const ix = values.from !== undefined ? Number(values.from) : bag.suggestions.findIndex((s) => s.key === rest[0]);
    const s = bag.suggestions[ix];
    if (!s) throw new Error('no matching discover suggestion; run aik adapters discover first');
    if (s.value.startsWith('skill:')) {
      const name = s.value.slice('skill:'.length);
      applyDiscoverSkill(ws, { ...s, name, path: s.path ?? `adapters/${name}` });
      await setAdapter(ws, rest[0], s.value, { skillPath: `adapters/${name}`, out: console.log, yesInstall: [] });
    } else await setAdapter(ws, rest[0], s.value, { out: console.log });
    return;
  }
  if (cmd === 'set') {
    if (rest.length !== 2) { console.error(`set takes <type> and <value>.\n\n${USAGE}`); process.exit(1); }
    const r = await setAdapter(ws, rest[0], rest[1], { personal: values.personal, breakGlass: values['break-glass'], reason: values.reason, skillPath: values.path, approvedBy: values['approved-by'], yesInstall: values['yes-install'] ?? [], out: console.log });
    for (const l of r.lines) console.log(l);
    return;
  }
  if (cmd === 'remove') {
    if (rest.length !== 1) { console.error(`remove takes <type>.\n\n${USAGE}`); process.exit(1); }
    for (const l of removeAdapter(ws, rest[0], { personal: values.personal }).lines) console.log(l);
    return;
  }
  console.error(`unknown command "${cmd}"\n\n${USAGE}`);
  process.exit(1);
}

if (isMain(import.meta.url)) {
  main().catch((e) => { console.error(`error: ${e.message}`); process.exit(1); });
}
