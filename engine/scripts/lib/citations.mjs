// Claim-level citations: parsing the footnote definitions at the bottom of a kb/ page and
// resolving each one against the thing it points at.
//
// Format of one definition (a Markdown footnote, one line):
//
//   [^1]: [pebble-api@2d462c2] src/orders/checkout.ts:4-9                       code at a commit
//   [^2]: [ordering-design] L19-19 "An order that is not paid within 15 minutes"  lines of sources/normalized/<id>.md
//   [^3]: [kitchen-sync-2026-09-03] @00:00:10 "the display app used to crash"     transcript turn by timestamp
//   [^4]: [pebble-api-prs] #123 "Retry the card charge once"                      a pull request in a github-pr source
//   [^5]: [work/PEB-42/story.md] L12-14 "No text between 22:00 and 07:00"        lines of a workspace file (findings and generated work artifacts only)
//
// What resolving proves: the source exists in the manifest, the normalized file is the one that
// was ingested (hash), the line range is inside the file, the PR or timestamp exists, and the
// quote appears verbatim (whitespace-normalized) in the cited place. For code, with a local
// clone registered: the commit and path exist and the lines are in range. It does NOT prove the
// cited text supports the statement it is attached to: that is the second agent's job.
import fs from 'node:fs';
import path from 'node:path';
import { sha256, safeJoin } from './fs-safe.mjs';
import { git } from './git.mjs';

export const QUOTE_MIN_CHARS = 20;
export const QUOTE_SEGMENT_MIN_CHARS = 8;
export const QUOTE_MAX_CHARS = 400;
export const RANGE_WARN_LINES = { code: 80, text: 40 };

const DEF_RE = /^\[\^([A-Za-z0-9_-]+)\]:[ \t]+(.*)$/;
const REF_RE = /\[\^([A-Za-z0-9_-]+)\](?!:)/g;
// A source id, or (for findings and generated work artifacts) a workspace file under work/ or kb/.
const WS_FILE = String.raw`(?:work|kb)\/[A-Za-z0-9][A-Za-z0-9._\/-]{0,160}\.md`;
const CITE_RE = new RegExp(String.raw`^\[([a-z0-9][a-z0-9-]{0,62}|${WS_FILE})(?:@([0-9a-f]{7,64}))?\][ \t]+(\S+)(?:[ \t]+"((?:[^"\\]|\\.)*)")?[ \t]*$`);
export const isWorkspaceFileSource = (id) => /^(?:work|kb)\//.test(id);

/** Footnote definitions and references in a page body (code fences are ignored). */
export function parseFootnotes(body, startLine = 1) {
  const defs = [];
  const refs = [];
  let fence = false;
  body.split('\n').forEach((raw, i) => {
    const line = startLine + i;
    if (/^\s*```/.test(raw)) { fence = !fence; return; }
    if (fence) return;
    const d = DEF_RE.exec(raw);
    if (d) { defs.push({ id: d[1], line, text: d[2].trim() }); return; }
    const scan = raw.replace(/`[^`]*`/g, (m) => ' '.repeat(m.length));
    for (const m of scan.matchAll(REF_RE)) refs.push({ id: m[1], line });
  });
  return { defs, refs };
}

/** Locator token as written in the citation tail (after the source bracket group). */
export function citationLocatorFromTail(text) {
  const m = CITE_RE.exec(String(text ?? '').trim());
  return m ? m[3] : null;
}

/** Parse the text after "[^n]: ". Returns { cit } or { error }. */
export function parseCitation(text) {
  const m = CITE_RE.exec(text);
  if (!m) {
    return { error: 'unreadable citation. Expected: [source-id] <locator> "<quote>" where the locator is path:10-20 (code, with [source-id@commit]), L10-20, #123 (pull request) or @00:12:31 (transcript)' };
  }
  const [, source, commit, locator, rawQuote] = m;
  const cit = { source, commit: commit ?? null, quote: rawQuote === undefined ? null : rawQuote.replace(/\\"/g, '"') };
  let x;
  if ((x = /^@((?:\d{1,2}:)?\d{1,2}:\d{2})$/.exec(locator))) {
    cit.kind = 'time';
    cit.ts = padTs(x[1]);
  } else if ((x = /^#(\d+)$/.exec(locator))) {
    cit.kind = 'pr';
    cit.pr = Number(x[1]);
  } else if ((x = /^L(\d+)(?:-(\d+))?$/.exec(locator))) {
    cit.kind = 'lines';
    cit.start = Number(x[1]);
    cit.end = x[2] ? Number(x[2]) : cit.start;
  } else if ((x = /^([^\s:"@#][^\s:"]*):(\d+)(?:-(\d+))?$/.exec(locator))) {
    cit.kind = 'code';
    cit.path = x[1];
    cit.start = Number(x[2]);
    cit.end = x[3] ? Number(x[3]) : cit.start;
  } else {
    return { error: `unreadable locator "${locator}". Use path:10-20, L10-20, #123 or @00:12:31` };
  }
  if (cit.start !== undefined && (cit.start < 1 || cit.end < cit.start)) return { error: `line range ${cit.start}-${cit.end} is not valid (lines start at 1 and the end must not precede the start)` };
  return { cit };
}

export function padTs(ts) {
  const parts = ts.split(':');
  while (parts.length < 3) parts.unshift('0');
  return parts.map((p) => p.padStart(2, '0')).join(':');
}

export const normWs = (s) => String(s).replace(/\s+/g, ' ').trim();

export function quoteSegments(quote) {
  return quote.split(/\s*(?:\.\.\.|\u2026)\s*/).map(normWs).filter(Boolean);
}

/** Every segment of the quote (split on "...") appears, in order, in the text. Case-sensitive, whitespace-normalized. */
export function quoteAppearsIn(text, quote) {
  const hay = normWs(text);
  let pos = 0;
  for (const seg of quoteSegments(quote)) {
    const at = hay.indexOf(seg, pos);
    if (at === -1) return false;
    pos = at + seg.length;
  }
  return true;
}

/** Hash of a normalized file, recorded in the manifest at ingest time so later edits are detectable. */
export const normalizedHash = (text) => sha256(text);

const splitLines = (text) => {
  const lines = text.replace(/\r\n?/g, '\n').split('\n');
  if (lines.length && lines[lines.length - 1] === '') lines.pop();
  return lines;
};

// A commit that exists in a clone keeps existing, and a path at a commit never changes, so every resolver of the
// process shares these (lint-kb lints work/ too, with a resolver of its own).
const commitsInClones = new Set();
const shownInClones = new Map();

/**
 * A resolver bound to one workspace. resolve(cit, {pageCommit}) returns
 *   { status: 'ok' | 'unchecked' | 'error', code?, msg?, text? , startLine?, endLine? }
 * `text` is the cited text (the lines in range, or the PR section / transcript turn) so other tools can show it.
 */
export function createResolver(ws, manifest, local) {
  const byId = new Map(manifest.sources.map((s) => [s.id, s]));
  const fileCache = new Map();
  const integrity = new Map(); // source id -> { code, msg } | null
  const repoCache = new Map();

  function normalizedFile(id) {
    const src = byId.get(id);
    if (fileCache.has(id)) return fileCache.get(id);
    let result;
    const rel = src.normalized ?? `sources/normalized/${id}.md`;
    const abs = path.resolve(ws, rel);
    const dir = path.resolve(ws, 'sources', 'normalized');
    if (!abs.startsWith(dir + path.sep) || !fs.existsSync(abs)) {
      result = { missing: true, rel };
    } else {
      const text = fs.readFileSync(abs, 'utf8');
      result = { rel, text, lines: splitLines(text) };
      if (!src.normalized_hash) integrity.set(id, { code: 'source-unhashed', level: 'warning', msg: `source "${id}" has no normalized_hash in the manifest, so edits to ${rel} cannot be detected; re-ingest it` });
      else if (normalizedHash(text) !== src.normalized_hash) integrity.set(id, { code: 'source-modified', level: 'error', msg: `${rel} no longer matches the hash recorded when "${id}" was ingested. Quotes cannot be trusted against an edited source: re-ingest it from the original` });
    }
    fileCache.set(id, result);
    return result;
  }

  function repoShow(id, commit, relPath) {
    const root = local.repo_paths?.[id];
    if (!root || !fs.existsSync(root)) return { unchecked: `no local clone of "${id}" is registered in .aik/local.yaml` };
    const key = `${id}@${commit}:${relPath}`;
    if (repoCache.has(key)) return repoCache.get(key);
    const clone = path.resolve(root);
    const shownKey = `${clone}\0${commit}:${relPath}`;
    let result = shownInClones.get(shownKey);
    if (result) {
      repoCache.set(key, result);
      return result;
    }
    if (!commitsInClones.has(`${clone}\0${commit}`)) {
      try {
        git(['cat-file', '-e', `${commit}^{commit}`], { cwd: root });
        commitsInClones.add(`${clone}\0${commit}`);
      } catch {
        result = { error: { code: 'citation-commit-unknown', msg: `commit ${commit} does not exist in the local clone of "${id}"` } };
        repoCache.set(key, result);
        return result;
      }
    }
    try {
      const text = git(['show', `${commit}:${relPath}`], { cwd: root });
      result = { text, lines: splitLines(text) };
    } catch {
      result = { error: { code: 'citation-file-missing', msg: `${relPath} does not exist in "${id}" at commit ${commit}` } };
    }
    shownInClones.set(shownKey, result);
    repoCache.set(key, result);
    return result;
  }

  function checkRange(cit, lines, what) {
    if (cit.end > lines.length) return { code: 'citation-range', msg: `lines ${cit.start}-${cit.end} are out of range: ${what} has ${lines.length} lines` };
    return null;
  }

  function wholeLineQuoteOk(cit, lineText) {
    if (cit.start !== cit.end || cit.quote === null) return false;
    const segs = quoteSegments(cit.quote);
    const quoteNorm = normWs(segs.join(''));
    const lineNorm = normWs(String(lineText ?? '').trim());
    return lineNorm.length > 0 && quoteNorm === lineNorm;
  }

  function checkQuote(cit, text, where, lineSlice) {
    if (cit.quote === null) return null;
    const segs = quoteSegments(cit.quote);
    const total = segs.join('').length;
    const lineText = lineSlice ?? (cit.start === cit.end ? text.trim() : null);
    if (total < QUOTE_MIN_CHARS && wholeLineQuoteOk(cit, lineText)) return null;
    if (total > QUOTE_MAX_CHARS) return { code: 'citation-quote-long', msg: `quote is ${total} characters; keep it to the shortest passage that supports the claim (max ${QUOTE_MAX_CHARS})` };
    if (total < QUOTE_MIN_CHARS) return { code: 'citation-quote-short', msg: `quote is only ${total} characters; quote enough of the passage (at least ${QUOTE_MIN_CHARS}) that a match means something` };
    if (segs.some((s) => s.length < QUOTE_SEGMENT_MIN_CHARS && !wholeLineQuoteOk(cit, lineText))) {
      return { code: 'citation-quote-short', msg: `a quote fragment between "..." is shorter than ${QUOTE_SEGMENT_MIN_CHARS} characters` };
    }
    if (!quoteAppearsIn(text, cit.quote)) return { code: 'citation-quote-missing', msg: `the quote does not appear verbatim ${where}` };
    return null;
  }

  /** A citation of a file inside this workspace (an approved artifact or a page), by line range with a verbatim quote. */
  function resolveWorkspaceFile(cit) {
    const fail = (code, msg) => ({ status: 'error', code, msg });
    if (cit.kind !== 'lines') return fail('citation-locator', `"${cit.source}" is a workspace file: cite it as L<a>-<b> with a quote`);
    if (cit.commit) return fail('citation-locator', 'only code citations carry @commit');
    if (cit.quote === null) return fail('citation-quote-required', 'a quote is required: copy the shortest supporting passage verbatim');
    if (cit.source.split('/').some((seg) => seg === '..' || seg === '.')) return fail('citation-path-invalid', `path "${cit.source}" must not contain ".."`);
    let abs;
    try { abs = safeJoin(ws, cit.source); } catch { return fail('citation-path-invalid', `${cit.source} is outside the workspace`); }
    if (!fs.existsSync(abs) || !fs.statSync(abs).isFile()) return fail('citation-file-missing', `${cit.source} does not exist`);
    const lines = splitLines(fs.readFileSync(abs, 'utf8'));
    const r = checkRange(cit, lines, cit.source);
    if (r) return fail(r.code, r.msg);
    const text = lines.slice(cit.start - 1, cit.end).join('\n');
    const q = checkQuote(cit, text, `in ${cit.source} lines ${cit.start}-${cit.end}`);
    if (q) return fail(q.code, q.msg);
    return { status: 'ok', text, startLine: cit.start, endLine: cit.end, all: lines };
  }

  function resolve(cit, { pageCommit } = {}) {
    if (isWorkspaceFileSource(cit.source)) return resolveWorkspaceFile(cit);
    const src = byId.get(cit.source);
    if (!src) return { status: 'error', code: 'citation-source-unknown', msg: `source "${cit.source}" is not in sources/manifest.yaml` };
    const fail = (code, msg) => ({ status: 'error', code, msg });

    // locator must suit the source type
    if (cit.kind === 'code') {
      if (src.type !== 'repo') return fail('citation-locator', `"${cit.source}" is a ${src.type} source; a path:lines locator is for repo sources. Use L<a>-<b> with a quote`);
      if (!cit.commit) return fail('citation-commit-missing', `a code citation needs the commit: [${cit.source}@<commit>]`);
      if (/(^|\/)\.\.(\/|$)/.test(cit.path) || cit.path.startsWith('/')) return fail('citation-path-invalid', `path "${cit.path}" must be relative and must not contain ".."`);
      const snap = byId.get(cit.source)?.commit?.slice(0, 7);
      const commitOk = !pageCommit
        || pageCommit.startsWith(cit.commit) || cit.commit.startsWith(pageCommit)
        || (snap && (snap.startsWith(cit.commit) || cit.commit.startsWith(snap)));
      if (!commitOk) {
        return fail('citation-commit-mismatch', `cites commit ${cit.commit} but the page is stamped verified_at.commit ${pageCommit} (and not the manifest snapshot for "${cit.source}"); cite the commit the page was checked at`);
      }
      const shown = repoShow(cit.source, cit.commit, cit.path);
      if (shown.unchecked) return { status: 'unchecked', reason: shown.unchecked };
      if (shown.error) return fail(shown.error.code, shown.error.msg);
      const bad = checkRange(cit, shown.lines, `${cit.path} at ${cit.commit}`);
      if (bad) return fail(bad.code, bad.msg);
      const text = shown.lines.slice(cit.start - 1, cit.end).join('\n');
      const q = checkQuote(cit, text, `in ${cit.path} lines ${cit.start}-${cit.end} at ${cit.commit}`);
      if (q) return fail(q.code, q.msg);
      const warn = cit.end - cit.start + 1 > RANGE_WARN_LINES.code ? { code: 'citation-range-wide', msg: `cites ${cit.end - cit.start + 1} lines; cite the lines that carry the claim` } : null;
      return { status: 'ok', text, startLine: cit.start, endLine: cit.end, all: shown.lines, warn };
    }

    if (cit.commit) return fail('citation-locator', 'only code citations carry @commit; this source is read from sources/normalized/');
    if (cit.quote === null) return fail('citation-quote-required', 'a quote is required for citations of anything but code: copy the shortest supporting passage verbatim');
    if (cit.kind === 'pr' && src.type !== 'github-pr') return fail('citation-locator', `#<number> locators are for github-pr sources; "${cit.source}" is a ${src.type} source`);
    if (cit.kind === 'time' && src.type !== 'transcript') return fail('citation-locator', `@timestamp locators are for transcript sources; "${cit.source}" is a ${src.type} source`);

    const nf = normalizedFile(cit.source);
    if (nf.missing) return fail('citation-file-missing', `${nf.rel} does not exist; ingest "${cit.source}" first`);
    const bad = integrity.get(cit.source);
    if (bad && bad.level === 'error') return fail(bad.code, bad.msg);

    if (cit.kind === 'lines') {
      if (src.type === 'transcript' && nf.lines.some((l) => /\[(?:\d{1,2}:)?\d{2}:\d{2}\]/.test(l))) {
        return fail('citation-transcript-time', 'this transcript has timestamps; cite the turn with @HH:MM:SS so the reader can find it in the recording');
      }
      if (src.type === 'github-pr') return fail('citation-locator', 'cite a pull request as #<number>');
      const r = checkRange(cit, nf.lines, nf.rel);
      if (r) return fail(r.code, r.msg);
      const text = nf.lines.slice(cit.start - 1, cit.end).join('\n');
      const q = checkQuote(cit, text, `in ${nf.rel} lines ${cit.start}-${cit.end}`);
      if (q) {
        const whole = quoteAppearsIn(nf.text, cit.quote);
        return fail(q.code, whole ? `${q.msg}, though it does appear elsewhere in the file: fix the line range` : q.msg);
      }
      const warn = cit.end - cit.start + 1 > RANGE_WARN_LINES.text ? { code: 'citation-range-wide', msg: `cites ${cit.end - cit.start + 1} lines; cite the passage that carries the claim` } : null;
      return { status: 'ok', text, startLine: cit.start, endLine: cit.end, all: nf.lines, warn };
    }

    if (cit.kind === 'pr') {
      const head = new RegExp(`^##\\s+#${cit.pr}\\b`);
      const at = nf.lines.findIndex((l) => head.test(l));
      if (at === -1) return fail('citation-pr-missing', `no pull request #${cit.pr} in ${nf.rel}`);
      let end = nf.lines.findIndex((l, i) => i > at && /^##\s+#\d+\b/.test(l));
      if (end === -1) end = nf.lines.length;
      const text = nf.lines.slice(at, end).join('\n');
      const q = checkQuote(cit, text, `in pull request #${cit.pr} of ${cit.source}`);
      if (q) return fail(q.code, q.msg);
      return { status: 'ok', text, startLine: at + 1, endLine: end };
    }

    // time
    const idx = nf.lines.findIndex((l) => [...l.matchAll(/\[((?:\d{1,2}:)?\d{2}:\d{2})\]/g)].some((m) => padTs(m[1]) === cit.ts));
    if (idx === -1) return fail('citation-time-missing', `no turn at ${cit.ts} in ${nf.rel}`);
    const q = checkQuote(cit, nf.lines[idx], `in the turn at ${cit.ts} of ${cit.source}`);
    if (q) return fail(q.code, q.msg);
    return { status: 'ok', text: nf.lines[idx], startLine: idx + 1, endLine: idx + 1 };
  }

  /**
   * Reads the files that `cits` cite in each registered clone with one `git cat-file --batch`, so resolve() needs no git
   * call for them. Whatever the batch does not answer with a commit or a file (missing, ambiguous, a folder) is left to
   * resolve(), which asks git itself and reports what it says.
   */
  function prefetch(cits) {
    const wanted = new Map();
    for (const cit of cits) {
      if (cit?.kind !== 'code' || !cit.commit || byId.get(cit.source)?.type !== 'repo') continue;
      if (/(^|\/)\.\.?(\/|$)/.test(cit.path) || cit.path.startsWith('/')) continue;
      const root = local.repo_paths?.[cit.source];
      if (!root || !fs.existsSync(root)) continue;
      const clone = path.resolve(root);
      const object = `${cit.commit}:${cit.path}`;
      if (shownInClones.has(`${clone}\0${object}`)) continue;
      if (!wanted.has(clone)) wanted.set(clone, { root, commits: new Set(), objects: new Set() });
      const w = wanted.get(clone);
      if (!commitsInClones.has(`${clone}\0${cit.commit}`)) w.commits.add(cit.commit);
      w.objects.add(object);
    }
    for (const [clone, { root, commits, objects }] of wanted) {
      const asked = [...[...commits].map((c) => `${c}^{commit}`), ...objects];
      let out;
      try { out = git(['cat-file', '--batch'], { cwd: root, input: `${asked.join('\n')}\n`, encoding: 'buffer' }); } catch { continue; }
      let pos = 0;
      for (const name of asked) {
        const eol = out.indexOf(10, pos);
        if (eol === -1) break;
        const head = /^[0-9a-f]+ ([a-z]+) (\d+)$/.exec(out.toString('utf8', pos, eol));
        pos = eol + 1;
        if (!head) continue;
        const body = out.subarray(pos, pos + Number(head[2]));
        pos += Number(head[2]) + 1;
        if (name.endsWith('^{commit}')) {
          if (head[1] === 'commit') commitsInClones.add(`${clone}\0${name.slice(0, -'^{commit}'.length)}`);
        } else if (head[1] === 'blob' && commitsInClones.has(`${clone}\0${name.slice(0, name.indexOf(':'))}`)) {
          const text = body.toString('utf8');
          shownInClones.set(`${clone}\0${name}`, { text, lines: splitLines(text) });
        }
      }
    }
  }

  return { resolve, prefetch, integrity, sourceById: byId };
}

/** The code citations ([source@commit] path:lines) among the footnote definitions of a page or artifact body. */
export function codeCitations(body) {
  return parseFootnotes(String(body ?? '')).defs.map((d) => parseCitation(d.text).cit).filter((c) => c?.kind === 'code' && c.commit);
}
