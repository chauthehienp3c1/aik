// The command-line side of `aik ingest <item...>`: tell the new mixed form from the existing subcommands, choose the workspace
// (creating the default one when there is none), and run src/ingest-mixed.mjs. Everything after `aik ingest folder|repo|...` still
// goes to the workspace's own script, unchanged (bin/aik).
import { parseArgs } from 'node:util';
import { TRUST_TIERS } from '../engine/scripts/lib/constants.mjs';
import { resolveWorkspaceChoice, pickWorkspace, WorkspaceChooseError } from './resolve.mjs';
import { ensureDefaultWorkspace } from './default-workspace.mjs';
import { ingestMixed } from './ingest-mixed.mjs';
import { DepsMissing } from './convert/util.mjs';

/** The first word of every existing `aik ingest` subcommand. A folder with one of these names is given as ./name. */
export const INGEST_SUBCOMMANDS = new Set(['repo', 'markdown', 'pdf', 'transcript', 'github-pr', 'folder', 'locate', 'scan', 'url', 'mark']);

export const MIXED_HELP = `Usage: aik ingest <item> [<item> ...] [--trust TIER] [--date YYYY-MM-DD] [--note TEXT] [--no-index]
Brings in any mix of material with one command. Each <item> is one of:
  a folder       every file in it (Word, Excel, PDF, HTML, zip, Markdown, text, transcripts); a folder with .git is a code repository
  a file         .docx .xlsx .pdf .html .zip .md .txt .vtt
  a web page     https://...  (a link to a code repository, such as https://github.com/org/name, is ingested as code)
  a repository   a clone path, or a git URL
One line per item; one failing item never stops the others (exit 1 if any failed). Run again any time: what did not change is left alone.
Word, Excel, PDF and HTML are converted to Markdown; whatever cannot be carried over (pictures, comments, pages without text) is listed, never skipped silently.
A web page that contains personal data is brought in and the personal data is reported for you to decide; a page that contains a secret, a link with a user name or password, or a non-https link is refused.
With no workspace on this machine, one is created at ~/aik-knowledge (AIK_KNOWLEDGE_DIR changes where). Use --ws <name> for another.
The older forms (aik ingest folder|repo|markdown|pdf|transcript|github-pr|url|scan|mark|locate ...) work as before; for a folder named like one of them, write ./folder.`;

const OPTIONS = { trust: { type: 'string' }, date: { type: 'string' }, note: { type: 'string' }, 'no-index': { type: 'boolean' }, help: { type: 'boolean' } };

/** null when `rest` (the arguments after `aik ingest`) is one of the existing subcommands or something this form does not take. */
export function parseMixed(rest) {
  let parsed;
  try { parsed = parseArgs({ args: rest, options: OPTIONS, allowPositionals: true, strict: true }); } catch { return null; }
  const first = parsed.positionals[0];
  if (!first || INGEST_SUBCOMMANDS.has(first)) return null;
  return parsed;
}

/** Runs the mixed form. Returns the exit status. */
export async function runMixedIngest(parsed, { wsName, cwd = process.cwd(), env = process.env, say = console.log, err = console.error } = {}) {
  const { values, positionals } = parsed;
  if (values.help) { say(MIXED_HELP); return 0; }
  if (values.trust && !TRUST_TIERS.includes(values.trust)) { err(`aik ingest: --trust must be one of ${TRUST_TIERS.join(', ')}`); return 1; }
  let ws;
  try {
    const choice = resolveWorkspaceChoice({ cwd, name: wsName, env });
    if (choice.status === 'none') {
      const r = ensureDefaultWorkspace({ env });
      say(r.created
        ? `Created your knowledge folder at ${r.path} (nothing was asked; it stays on this computer, and later runs use it).`
        : `Using your knowledge folder at ${r.path}.`);
      ws = r.path;
    } else if (choice.status === 'choose' && choice.candidates.length === 1 && !wsName && !env.AIK_WORKSPACE) {
      // run from a folder that has the one workspace somewhere below it (your home folder, with ~/aik-knowledge): nothing to choose
      const only = choice.candidates[0];
      err(`Using workspace: ${only.name}${only.team ? ` (${only.team})` : ''}`);
      ws = only.path;
    } else {
      ws = pickWorkspace('ingest', { cwd, name: wsName, env });
    }
  } catch (e) {
    if (e instanceof WorkspaceChooseError) { say(JSON.stringify(e.report, null, 2)); return e.report.exit; }
    err(e.message.startsWith('aik') ? e.message : `aik ingest: ${e.message}`);
    return 1;
  }
  try {
    const r = await ingestMixed({ ws, items: positionals, trust: values.trust, date: values.date, note: values.note, noIndex: values['no-index'], cwd, env, say, warn: err });
    return r.failed ? 1 : 0;
  } catch (e) {
    err(e instanceof DepsMissing || e.name === 'WorkspaceBusy' ? `aik ingest: ${e.message}` : `aik ingest: ${String(e.message ?? e).split('\n')[0]}`);
    return 1;
  }
}
