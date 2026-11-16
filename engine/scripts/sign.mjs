#!/usr/bin/env node
// Sign or re-sign aik-provenance.json for a publish output folder (SSH key).
import fs from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { isMain } from './lib/fs-safe.mjs';
import { loadConfig, resolveWorkspace } from './lib/workspace.mjs';
import { cliUsage } from './lib/cli-hint.mjs';
import { publishAttributionOptions, signDirectory } from './lib/provenance.mjs';

const USAGE = cliUsage(`Usage: node scripts/sign.mjs <output-dir> [--key <path>] [--workspace <dir>]

Writes aik-provenance.json from the files in the folder (if needed), then signs it with:
  ssh-keygen -Y sign -f <key> -n aik-doc

The key path comes from --key, signing.key in aik.config.yaml, or AIK_SIGNING_KEY.`);

export function runSign(argv, { out = console.log } = {}) {
  const args = parseArgs({
    args: argv,
    allowPositionals: true,
    strict: true,
    options: {
      key: { type: 'string' },
      workspace: { type: 'string' },
      help: { type: 'boolean' },
    },
  });
  if (args.values.help || args.positionals.length !== 1) {
    out(USAGE);
    return args.values.help ? 0 : 1;
  }
  const dir = path.resolve(args.positionals[0]);
  if (!fs.existsSync(dir) || !fs.statSync(dir).isDirectory()) throw new Error(`Not a folder: ${dir}`);
  const ws = args.values.workspace ? resolveWorkspace(args.values.workspace) : process.cwd();
  const config = loadConfig(ws, { check: false });
  const attr = publishAttributionOptions(config);
  const key = args.values.key ?? attr.key;
  if (!key) throw new Error('No signing key: pass --key, set signing.key in aik.config.yaml, or set AIK_SIGNING_KEY');
  let target = 'unknown';
  const manifest = path.join(dir, 'aik-provenance.json');
  if (fs.existsSync(manifest)) {
    try { target = JSON.parse(fs.readFileSync(manifest, 'utf8')).target ?? target; } catch { /* keep unknown */ }
  }
  const version = config.engine_version;
  signDirectory(dir, { target, version, keyPath: key });
  out(`Signed ${dir}/aik-provenance.json`);
  return 0;
}

if (isMain(import.meta.url)) {
  try {
    process.exit(runSign(process.argv.slice(2)));
  } catch (e) {
    console.error(`error: ${e.message}`);
    process.exit(1);
  }
}