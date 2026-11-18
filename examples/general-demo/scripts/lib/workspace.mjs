// Loading and saving the three workspace data files: config, manifest, local paths.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parse, stringify } from './yaml-lite.mjs';
import { validate } from './schema.mjs';
import { safeJoin, writeFileEnsured } from './fs-safe.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));

/** Engine-side layout: <engine>/scripts/lib -> <engine>/schema. Workspace: scripts/lib -> .aik/schema. */
export function schemaDir() {
  for (const c of [path.join(HERE, '..', '..', '.aik', 'schema'), path.join(HERE, '..', '..', 'schema')]) {
    if (fs.existsSync(path.join(c, 'config.schema.json'))) return c;
  }
  throw new Error('Cannot find the schema directory next to these scripts (expected .aik/schema or ../schema).');
}

export function loadSchema(name) {
  return JSON.parse(fs.readFileSync(path.join(schemaDir(), `${name}.schema.json`), 'utf8'));
}

export function engineSchemaVersion() {
  return JSON.parse(fs.readFileSync(path.join(schemaDir(), 'version.json'), 'utf8')).schema_version;
}

export function resolveWorkspace(arg) {
  const ws = path.resolve(arg ?? process.cwd());
  if (!fs.existsSync(path.join(ws, 'aik.config.yaml'))) {
    throw new Error(`${ws} is not an aik workspace (no aik.config.yaml). Run from the workspace root or pass --workspace <dir>.`);
  }
  return ws;
}

export function readYamlFile(file, opts) {
  try {
    return parse(fs.readFileSync(file, 'utf8'), opts);
  } catch (e) {
    e.message = `${path.basename(file)}: ${e.message}`;
    throw e;
  }
}

export function loadConfig(ws, { check = true } = {}) {
  const cfg = readYamlFile(path.join(ws, 'aik.config.yaml'));
  if (check) {
    const errs = validate(cfg, loadSchema('config'));
    if (errs.length) throw new Error(`aik.config.yaml is invalid:\n  ${errs.join('\n  ')}`);
  }
  return cfg;
}

const MANIFEST_HEADER = `# Source manifest - one entry per ingested source. Written by scripts/ingest.mjs; committed.
# Raw exports live in sources/exports/ and are NOT committed (see .gitignore).
# trust tiers (highest first): code, history, tickets, transcript, human-docs, ai-or-undated
`;

export function loadManifest(ws, { check = true } = {}) {
  const file = path.join(ws, 'sources', 'manifest.yaml');
  if (!fs.existsSync(file)) throw new Error('sources/manifest.yaml is missing');
  const m = readYamlFile(file, { numbers: false });
  if (m && typeof m.schema_version === 'string') m.schema_version = Number(m.schema_version);
  if (check) {
    const errs = validate(m, loadSchema('manifest'));
    if (errs.length) throw new Error(`sources/manifest.yaml is invalid:\n  ${errs.join('\n  ')}`);
    const seen = new Set();
    for (const s of m.sources) {
      if (seen.has(s.id)) throw new Error(`sources/manifest.yaml: duplicate source id "${s.id}"`);
      seen.add(s.id);
    }
  }
  return m;
}

export function saveManifest(ws, manifest) {
  const file = safeJoin(ws, 'sources', 'manifest.yaml');
  writeFileEnsured(file, MANIFEST_HEADER + stringify(manifest));
}

/**
 * Machine-local, git-ignored: where this checkout keeps each repo source and each exported file, this person's own `adapters:`
 * choices, `connectors:` (the MCP servers `aik` wrote into .cursor/mcp.json for them, so `adapters remove` can take them out),
 * and `ownership:` (where this person keeps ownership notes for each repo: `ownership.place.<source-id>` is `repo` or `workspace`).
 */
export function loadLocal(ws) {
  const file = path.join(ws, '.aik', 'local.yaml');
  if (!fs.existsSync(file)) return { repo_paths: {}, export_paths: {}, adapters: {}, connectors: {}, ownership: {}, break_glass: {} };
  const v = readYamlFile(file, { numbers: false }) ?? {};
  return { repo_paths: v.repo_paths ?? {}, export_paths: v.export_paths ?? {}, adapters: v.adapters ?? {}, connectors: v.connectors ?? {}, ownership: v.ownership ?? {}, break_glass: v.break_glass ?? {} };
}

export function saveLocal(ws, local) {
  const file = safeJoin(ws, '.aik', 'local.yaml');
  writeFileEnsured(
    file,
    '# Machine-local (git-ignored): where this checkout keeps the code repos and the exported files named in the manifest, and this person\'s own adapter choices.\n' +
      stringify({
        repo_paths: local.repo_paths ?? {},
        ...(Object.keys(local.export_paths ?? {}).length ? { export_paths: local.export_paths } : {}),
        ...(Object.keys(local.adapters ?? {}).length ? { adapters: local.adapters } : {}),
        ...(Object.keys(local.break_glass ?? {}).length ? { break_glass: local.break_glass } : {}),
        ...(Object.keys(local.connectors ?? {}).length ? { connectors: local.connectors } : {}),
        ...(Object.keys(local.ownership ?? {}).length ? { ownership: local.ownership } : {}),
      }),
  );
}

/**
 * Replace a top-level block (`key:` plus its indented / "- " continuation lines) in a
 * YAML text without touching comments elsewhere. Returns the new text.
 */
export function replaceTopLevelBlock(text, key, newBlockText) {
  const lines = text.split('\n');
  const start = lines.findIndex((l) => l.startsWith(`${key}:`));
  if (start === -1) return text.replace(/\n*$/, '\n') + newBlockText.replace(/\n*$/, '\n');
  let end = start + 1;
  while (end < lines.length && (lines[end] === '' || /^\s/.test(lines[end]) || lines[end].startsWith('- '))) end++;
  // keep trailing blank lines out of the block
  while (end > start + 1 && lines[end - 1] === '') end--;
  return [...lines.slice(0, start), ...newBlockText.replace(/\n$/, '').split('\n'), ...lines.slice(end)].join('\n');
}

/** Set a top-level scalar line like `engine_version: 0.1.0`. */
export function setTopLevelScalar(text, key, value) {
  const re = new RegExp(`^${key}:.*$`, 'm');
  const line = `${key}: ${typeof value === 'number' ? value : JSON.stringify(String(value))}`;
  if (!re.test(text)) throw new Error(`aik.config.yaml has no "${key}:" line to update`);
  return text.replace(re, line);
}

/** How inferred statements are treated: 'forbid' (default; they become questions) or 'label'. */
export const groundingMode = (config) => config.grounding?.inference ?? 'forbid';

export function parseArgsOrExit(parseArgs, config, usage) {
  try {
    return parseArgs(config);
  } catch (e) {
    console.error(`${e.message}\n\n${usage}`);
    process.exit(1);
  }
}
