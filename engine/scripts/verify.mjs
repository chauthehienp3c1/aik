#!/usr/bin/env node
// Verify file hashes and optional SSH signature for a publish output folder.
import path from 'node:path';
import { parseArgs } from 'node:util';
import { isMain } from './lib/fs-safe.mjs';
import { cliUsage } from './lib/cli-hint.mjs';
import { verifyDirectory } from './lib/provenance.mjs';

const USAGE = cliUsage(`Usage: node scripts/verify.mjs <output-dir> [--allowed-signers <file>] [--identity <name>]

Re-hashes every file listed in aik-provenance.json and reports ok, modified, or missing.
When aik-provenance.json.sig exists, verifies it with ssh-keygen -Y verify if --allowed-signers is given.

Exit 0 when every file matches and the signature verifies (or is absent); non-zero on mismatch.`);

export function runVerify(argv, { out = console.log, err = console.error } = {}) {
  const args = parseArgs({
    args: argv,
    allowPositionals: true,
    strict: true,
    options: {
      'allowed-signers': { type: 'string' },
      identity: { type: 'string' },
      help: { type: 'boolean' },
    },
  });
  if (args.values.help || args.positionals.length !== 1) {
    out(USAGE);
    return args.values.help ? 0 : 1;
  }
  const dir = path.resolve(args.positionals[0]);
  out(`Verifying ${dir}`);
  const problems = verifyDirectory(dir, {
    allowedSigners: args.values['allowed-signers'],
    identity: args.values.identity,
    log: out,
  });
  if (problems) {
    err(`${problems} problem(s)`);
    return 1;
  }
  out('OK');
  return 0;
}

if (isMain(import.meta.url)) {
  try {
    process.exit(runVerify(process.argv.slice(2)));
  } catch (e) {
    console.error(`error: ${e.message}`);
    process.exit(1);
  }
}