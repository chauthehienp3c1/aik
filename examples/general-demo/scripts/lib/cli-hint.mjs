// How a script names a command in what it prints. Started through the `aik` command (which sets AIK_CLI=1) it says
// `aik ingest folder`; started directly it says `node scripts/ingest.mjs folder`, which works in a workspace on a machine
// without the aik command. Only for text shown to a person: anything written into a file (a generated page, a banner)
// must not use this, or the file would differ by how it was produced.

/** verb -> script. `aik <verb>` runs scripts/<script>.mjs of the workspace (src/run.mjs reads this table). */
export const VERBS = {
  status: 'status',
  ingest: 'ingest',
  sync: 'sync-sources',
  stale: 'check-stale',
  lint: 'lint-kb',
  index: 'index',
  search: 'search',
  banners: 'sync-status',
  cite: 'cite',
  findings: 'findings',
  work: 'work',
  review: 'review',
  publish: 'publish',
  sign: 'sign',
  verify: 'verify',
  explore: 'explore',
  onboard: 'onboard',
  adapters: 'adapters',
  own: 'own',
  coverage: 'coverage',
};

const VERB_OF = Object.fromEntries([
  ...Object.entries(VERBS).map(([verb, script]) => [script, verb]),
  ['build-index', 'index'], // library script; hints say aik index
]);

export const viaAik = (env = process.env) => env.AIK_CLI === '1';

/** hint('ingest', 'folder') -> "aik ingest folder" | "node scripts/ingest.mjs folder" */
export function hint(script, args = '', env = process.env) {
  const tail = args ? ` ${args}` : '';
  if (viaAik(env)) return `aik ${VERB_OF[script] ?? `run ${script}`}${tail}`;
  return `node scripts/${script}.mjs${tail}`;
}

/** Usage text for --help: `node scripts/ingest.mjs ...` reads `aik ingest ...` when the person started it through aik. */
export function cliUsage(text, env = process.env) {
  if (!viaAik(env)) return text;
  return text.replace(/node scripts\/([a-z][a-z-]*)\.mjs/g, (_, script) => `aik ${VERB_OF[script] ?? `run ${script}`}`);
}

/** The Cursor hand-off, said the same way everywhere. */
export const inCursor = (skill) => `in Cursor chat (not the terminal), type ${skill}`;
