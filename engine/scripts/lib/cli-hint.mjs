// How a script names a command in what it prints. Started through the `atlas` command (which sets ATLAS_CLI=1) it says
// `atlas ingest folder`; started directly it says `node scripts/ingest.mjs folder`, which works in a workspace on a machine
// without the atlas command. Only for text shown to a person: anything written into a file (a generated page, a banner)
// must not use this, or the file would differ by how it was produced.

/** verb -> script. `atlas <verb>` runs scripts/<script>.mjs of the workspace (src/run.mjs reads this table). */
export const VERBS = {
  status: 'status',
  ingest: 'ingest',
  sync: 'sync-sources',
  stale: 'check-stale',
  lint: 'lint-kb',
  index: 'build-index',
  banners: 'sync-status',
  cite: 'cite',
  findings: 'findings',
  work: 'work',
  review: 'review',
  publish: 'publish',
  explore: 'explore',
  adapters: 'adapters',
};

const VERB_OF = Object.fromEntries(Object.entries(VERBS).map(([verb, script]) => [script, verb]));

export const viaAtlas = (env = process.env) => env.ATLAS_CLI === '1';

/** hint('ingest', 'folder') -> "atlas ingest folder" | "node scripts/ingest.mjs folder" */
export function hint(script, args = '', env = process.env) {
  const tail = args ? ` ${args}` : '';
  if (viaAtlas(env)) return `atlas ${VERB_OF[script] ?? `run ${script}`}${tail}`;
  return `node scripts/${script}.mjs${tail}`;
}

/** Usage text for --help: `node scripts/ingest.mjs ...` reads `atlas ingest ...` when the person started it through atlas. */
export function cliUsage(text, env = process.env) {
  if (!viaAtlas(env)) return text;
  return text.replace(/node scripts\/([a-z][a-z-]*)\.mjs/g, (_, script) => `atlas ${VERB_OF[script] ?? `run ${script}`}`);
}

/** The Cursor hand-off, said the same way everywhere. */
export const inCursor = (skill) => `in Cursor chat (not the terminal), type ${skill}`;
