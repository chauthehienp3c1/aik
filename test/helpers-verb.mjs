// Kept apart from helpers.mjs because it loads the ingest command line, which most test files do not need.
import path from 'node:path';
import { findWorkspace, isAgentMode } from '../src/resolve.mjs';
import { parseMixed } from '../src/ingest-cli.mjs';
import { VERBS } from '../engine/scripts/lib/cli-hint.mjs';
import { legacyNestedSkills } from '../engine/scripts/lib/skill-layout.mjs';
import { ROOT, TEST_AIK_HOME, aik, cleanEnv, node } from './helpers.mjs';

/**
 * `aik <verb> ...args` run in the workspace folder `opts.cwd`, without the aik process: the workspace's own script, started
 * with the arguments and environment src/run.mjs gives it. Every other call (from another folder, with --ws, --workspace,
 * `--` or AIK_WORKSPACE, the mixed form of ingest, a status note about old skills) goes through `aik`. For tests of a
 * script; test/run.test.mjs tests how `aik` picks the workspace and starts its script.
 */
export function aikVerb(verb, args = [], opts = {}) {
  const ws = opts.cwd;
  const script = Object.hasOwn(VERBS, verb) ? VERBS[verb] : null;
  const env = { ...cleanEnv(process.env), AIK_HOME: TEST_AIK_HOME, ...(opts.env ?? {}) };
  const direct = script && ws && findWorkspace(ws) === ws
    && !args.some((a) => a === '--' || a.startsWith('--ws') || a.startsWith('--workspace'))
    && !env.AIK_WORKSPACE
    && !(verb === 'ingest' && parseMixed(args))
    && !(verb === 'status' && legacyNestedSkills(ws).length);
  if (!direct) return aik([verb, ...args], opts);
  const childEnv = { ...env, AIK_CLI: '1', AIK_ENGINE_ROOT: ROOT };
  if (isAgentMode(env)) childEnv.AIK_AGENT = '1';
  return node([path.join(ws, 'scripts', `${script}.mjs`), '--workspace', ws, ...args], { ...opts, env: childEnv });
}
