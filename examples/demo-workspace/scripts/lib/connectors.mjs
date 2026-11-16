// The built-in connectors aik can set up for a person, and the one gate every setup goes through.
//
// What "set up" means here, and all it ever means: add ONE entry to THIS workspace's .cursor/mcp.json (git-ignored) that
// Cursor starts on demand (hosted, `uvx pkg@version`, `npx pkg@version`, or `docker run image:tag`). Nothing is installed
// globally, no package manager is run by aik, no file outside the workspace is written, and no secret is written:
// credentials are `${env:NAME}` references to variables the person sets themselves.
//
// The gate: an install happens only when a person answered yes to THAT connector (prompt, default No) or named its type in
// --yes-install. A config file, an environment variable other than AIK_INSTALL_POLICY, or `aik upgrade` can never
// cause one. AIK_INSTALL_POLICY=never turns the gate off entirely.
import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';
import { spawnSync } from 'node:child_process';
import { safeJoin, writeFileEnsured, today } from './fs-safe.mjs';
import { loadLocal, saveLocal } from './workspace.mjs';
import { findSecrets } from './adapters.mjs';

export const MCP_FILE = '.cursor/mcp.json';

/**
 * Pinned on purpose: a version a person confirmed is the version that runs. Raise a pin in a release, with the changelog saying so.
 * Checked against the upstream releases and licences on 2026-11-15. `since` is the engine release that introduced the entry
 * (`aik upgrade` mentions newer ones; it enables none).
 */
export const CONNECTORS = [
  {
    id: 'atlassian-remote', key: 'confluence', preferred: true, since: '0.8.0',
    name: 'Atlassian Remote MCP Server', server: 'atlassian-remote',
    package: 'none (a hosted service, nothing is downloaded)',
    version: 'hosted by Atlassian, so not pinned by aik (endpoint /v2/mcp)',
    source: 'https://github.com/atlassian/atlassian-mcp-server', license: 'Apache-2.0',
    runs: 'on Atlassian\'s servers; nothing runs on this machine',
    access: 'aik only asks it for docs.fetch / docs.search (read-only). The service also offers write tools and your Atlassian permissions decide what it may do: aik cannot switch it to read-only. Turn the write tools off in Cursor\'s MCP settings, or choose the self-run server below, which is read-only by setting.',
    network: 'https://mcp.atlassian.com (sign-in in your browser, OAuth); your Atlassian Cloud site',
    credentials: 'none written anywhere (OAuth in the browser)',
    entry: () => ({ url: 'https://mcp.atlassian.com/v2/mcp' }),
  },
  {
    id: 'mcp-atlassian', key: 'confluence', preferred: false, since: '0.8.0',
    name: 'mcp-atlassian (community, self-run)', server: 'mcp-atlassian',
    package: 'mcp-atlassian on PyPI', version: '0.24.4 (pinned)',
    source: 'https://github.com/sooperset/mcp-atlassian', license: 'MIT',
    runs: 'on this machine, on demand: Cursor starts `uvx mcp-atlassian@0.24.4` (needs uv). Downloaded into uv\'s cache, not installed globally.',
    access: 'read-only: READ_ONLY_MODE=true is set in the entry',
    network: 'your Confluence site (the CONFLUENCE_URL you set)',
    credentials: 'you set CONFLUENCE_URL, CONFLUENCE_USERNAME and CONFLUENCE_API_TOKEN in your own environment; the entry holds only ${env:...} references',
    entry: () => ({
      command: 'uvx', args: ['mcp-atlassian@0.24.4'],
      env: { CONFLUENCE_URL: '${env:CONFLUENCE_URL}', CONFLUENCE_USERNAME: '${env:CONFLUENCE_USERNAME}', CONFLUENCE_API_TOKEN: '${env:CONFLUENCE_API_TOKEN}', READ_ONLY_MODE: 'true' },
    }),
  },
  {
    id: 'ms-365', key: 'onedrive', preferred: true, since: '0.8.0',
    name: 'Softeria ms-365-mcp-server', server: 'ms-365',
    package: '@softeria/ms-365-mcp-server on npm', version: '0.185.0 (pinned)',
    source: 'https://github.com/Softeria/ms-365-mcp-server', license: 'MIT',
    runs: 'on this machine, on demand: Cursor starts `npx -y @softeria/ms-365-mcp-server@0.185.0 --preset onedrive --read-only` (needs Node). Downloaded into npm\'s cache, not installed globally.',
    access: 'read-only: --read-only, and --preset onedrive limits it to OneDrive/SharePoint files',
    network: 'Microsoft Graph (graph.microsoft.com) and Microsoft sign-in (login.microsoftonline.com)',
    credentials: 'Microsoft sign-in in your browser; the token is kept by the server on this machine, not in the repository',
    entry: () => ({ command: 'npx', args: ['-y', '@softeria/ms-365-mcp-server@0.185.0', '--preset', 'onedrive', '--read-only'] }),
  },
  {
    id: 'github-mcp-server', key: 'github-pr', preferred: true, since: '0.8.0',
    name: 'GitHub MCP Server', server: 'github',
    package: 'ghcr.io/github/github-mcp-server (container image)', version: 'v2.1.0 (pinned image tag)',
    source: 'https://github.com/github/github-mcp-server', license: 'MIT',
    runs: 'on this machine, on demand: Cursor starts `docker run -i --rm ghcr.io/github/github-mcp-server:v2.1.0` (needs Docker). The image is pulled by Docker, not installed globally.',
    access: 'read-only: GITHUB_READ_ONLY=1 is set in the entry',
    network: 'api.github.com (or the GITHUB_HOST you set)',
    credentials: 'you set GITHUB_PERSONAL_ACCESS_TOKEN in your own environment (a read-only token is enough); the entry holds only a ${env:...} reference',
    entry: () => ({
      command: 'docker', args: ['run', '-i', '--rm', '-e', 'GITHUB_PERSONAL_ACCESS_TOKEN', '-e', 'GITHUB_READ_ONLY', 'ghcr.io/github/github-mcp-server:v2.1.0'],
      env: { GITHUB_PERSONAL_ACCESS_TOKEN: '${env:GITHUB_PERSONAL_ACCESS_TOKEN}', GITHUB_READ_ONLY: '1' },
    }),
  },
];

export const connectorsFor = (key) => CONNECTORS.filter((c) => c.key === key);
export const connectorById = (id) => CONNECTORS.find((c) => c.id === id);

/** AIK_INSTALL_POLICY=never: no install prompts, no installs, even when asked by flag. Only manual or what already exists. */
export const installPolicyNever = (env = process.env) => String(env.AIK_INSTALL_POLICY ?? '').trim().toLowerCase() === 'never';

export const POLICY_MESSAGE = 'AIK_INSTALL_POLICY=never is set: aik will not set up any connector. Sources stay manual, or use one you already have (aik adapters set <type> mcp:<server> | skill:<name>).';

/** The text a person reads before answering. Every field is shown, every time. */
export function disclosure(c) {
  return [
    `${c.name}   for ${c.key}${c.preferred ? '   (preferred)' : ''}`,
    `  Package:  ${c.package}`,
    `  Version:  ${c.version}`,
    `  Source:   ${c.source}`,
    `  License:  ${c.license}`,
    `  Runs:     ${c.runs}`,
    `  Access:   ${c.access}`,
    `  Network:  ${c.network}`,
    `  Secrets:  ${c.credentials}`,
    `  Changes:  adds one "${c.server}" entry to this workspace's ${MCP_FILE} (git-ignored; never global). Nothing else.`,
  ].join('\n');
}

/** Interactive only when both ends are a terminal. Anything else never prompts, and so never installs by itself. */
export const canPrompt = () => Boolean(process.stdin.isTTY && process.stdout.isTTY);

/** Read one line from the person. */
export function askLine(question) {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  return new Promise((resolve) => {
    let answered = false;
    rl.question(question, (a) => { answered = true; rl.close(); resolve(a); });
    rl.on('close', () => { if (!answered) resolve(''); }); // end of input is "no"
  });
}

/** 'yes' | 'own' | 'no'. Only y/yes and s/own mean anything; everything else, an empty line included, is no. */
export function parseAnswer(text) {
  const a = String(text ?? '').trim().toLowerCase();
  if (a === 'y' || a === 'yes') return 'yes';
  if (a === 's' || a === 'own') return 'own';
  return 'no';
}

/**
 * Show one connector and ask about THAT connector only. There is no "install all": each call is one connector, and an answer
 * such as "a" or "all" is a no. Returns 'yes' | 'own' | 'no'.
 */
export async function confirmConnector(c, { ask = askLine, out = console.log } = {}) {
  out(disclosure(c));
  return parseAnswer(await ask(`Set up ${c.name}? [y/N]  (s = I will supply my own adapter later) `));
}

// ---- writing and removing the one mcp.json entry ----------------------------------------------------------------------------

function git(ws, args) { return spawnSync('git', ['-c', 'core.fsmonitor=false', '-C', ws, ...args], { encoding: 'utf8' }); }

/** Refuse to touch a .cursor/mcp.json that git tracks (a team file) - and make this clone ignore one it does not track. */
function guardMcpFile(ws) {
  const inside = git(ws, ['rev-parse', '--is-inside-work-tree']);
  if (inside.error || inside.status !== 0) return null; // not a repository: nothing can be committed
  if (git(ws, ['ls-files', '--error-unmatch', '--', MCP_FILE]).status === 0) {
    throw new Error(`${MCP_FILE} is committed in this repository, so aik will not edit it. Add the "mcpServers" entry yourself (aik adapters shows the connector's details), or keep your own copy out of git.`);
  }
  if (git(ws, ['check-ignore', '-q', '--', MCP_FILE]).status === 0) return null;
  const exclude = git(ws, ['rev-parse', '--git-path', 'info/exclude']).stdout.trim();
  const prefix = git(ws, ['rev-parse', '--show-prefix']).stdout.trim();
  if (!exclude) throw new Error(`git does not ignore ${MCP_FILE} and its exclude file could not be found; add ${MCP_FILE} to .gitignore and run again`);
  const file = path.resolve(ws, exclude);
  const have = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '';
  const line = `/${prefix}${MCP_FILE}`;
  if (!have.split('\n').includes(line)) writeFileEnsured(file, `${have.replace(/\n*$/, have ? '\n' : '')}# personal MCP setup (added by aik)\n${line}\n`);
  return `note: your .gitignore does not list ${MCP_FILE}, so this clone now ignores it (.git/info/exclude). To do it for everyone, add that line to .gitignore.`;
}

function readMcp(ws) {
  const file = safeJoin(ws, MCP_FILE);
  if (!fs.existsSync(file)) return { file, json: { mcpServers: {} } };
  let json;
  try { json = JSON.parse(fs.readFileSync(file, 'utf8')); } catch (e) { throw new Error(`${MCP_FILE} is not valid JSON (${e.message}); fix it, then run this again`); }
  if (!json || typeof json !== 'object' || Array.isArray(json)) throw new Error(`${MCP_FILE} must be a JSON object`);
  if (json.mcpServers !== undefined && (typeof json.mcpServers !== 'object' || json.mcpServers === null || Array.isArray(json.mcpServers))) throw new Error(`${MCP_FILE}: "mcpServers" must be an object`);
  json.mcpServers ??= {};
  return { file, json };
}

/**
 * Add the connector's entry to this workspace's .cursor/mcp.json and record that aik did, in .aik/local.yaml.
 * CALL ONLY AFTER A PERSON CONFIRMED THIS CONNECTOR. Refuses under AIK_INSTALL_POLICY=never and never overwrites an entry that is
 * already there. -> { status: 'added'|'present', note? }
 */
export function installConnector(ws, c, { env = process.env } = {}) {
  if (installPolicyNever(env)) throw new Error(POLICY_MESSAGE);
  const entry = c.entry();
  const bad = findSecrets(entry, c.server);
  if (bad.length) throw new Error(`Engine bug: the ${c.id} entry would hold a secret-looking value (${bad[0].at}: ${bad[0].why})`);
  const note = guardMcpFile(ws);
  const { file, json } = readMcp(ws);
  if (Object.hasOwn(json.mcpServers, c.server)) return { status: 'present', note };
  json.mcpServers[c.server] = entry;
  writeFileEnsured(file, `${JSON.stringify(json, null, 2)}\n`);
  const local = loadLocal(ws);
  local.connectors = { ...local.connectors, [c.key]: { id: c.id, server: c.server, version: c.version.split(' ')[0], installed: today() } };
  saveLocal(ws, local);
  return { status: 'added', note };
}

/**
 * Take back what installConnector wrote for `key`: remove that one entry from .cursor/mcp.json, only if it is still exactly what aik
 * wrote (a hand-edited entry is left alone), and forget the record. -> { removed: boolean, server?, note? }
 */
export function uninstallConnector(ws, key, { keep = false } = {}) {
  const local = loadLocal(ws);
  const rec = local.connectors?.[key];
  if (!rec) {
    if (!keep) return { removed: false };
    for (const c of connectorsFor(key)) {
      const { json } = readMcp(ws);
      const have = json.mcpServers[c.server];
      if (have === undefined) continue;
      if (JSON.stringify(have) !== JSON.stringify(c.entry())) {
        return { removed: false, server: c.server, note: `"${c.server}" in ${MCP_FILE} was changed after aik wrote it, so it was left alone; delete it yourself if you do not want it` };
      }
      return { removed: false, server: c.server };
    }
    return { removed: false };
  }
  const c = connectorById(rec.id);
  const rest = { ...local.connectors };
  delete rest[key];
  local.connectors = rest;
  saveLocal(ws, local);
  if (!c) return { removed: false, note: `the record named a connector this engine does not know (${rec.id}); ${MCP_FILE} was left alone` };
  const { file, json } = readMcp(ws);
  const have = json.mcpServers[c.server];
  if (have === undefined) return { removed: false, server: c.server };
  const shared = Object.keys(rest).some((k) => rest[k].server === c.server);
  if (shared) return { removed: false, server: c.server, note: `"${c.server}" is still used for another source type, so it stays in ${MCP_FILE}` };
  if (JSON.stringify(have) !== JSON.stringify(c.entry())) return { removed: false, server: c.server, note: `"${c.server}" in ${MCP_FILE} was changed after aik wrote it, so it was left alone; delete it yourself if you do not want it` };
  if (keep) return { removed: false, server: c.server };
  delete json.mcpServers[c.server];
  if (Object.keys(json).length === 1 && Object.keys(json.mcpServers).length === 0) fs.rmSync(file); // the file only held what aik wrote
  else writeFileEnsured(file, `${JSON.stringify(json, null, 2)}\n`);
  return { removed: true, server: c.server };
}
