// "What did the slim artifact leave out?" - answered mechanically, without a model.
//
// A slim artifact (frontmatter `derived_from: <source id>`) cites its original line by line. The original is
// split into blocks (paragraphs, list items, table rows, code blocks); a block is "cited" when a citation of the
// artifact points at it (its line range overlaps, and the cited quote falls inside the block when it can be
// located). Everything else is left out, and this module sorts those blocks into three piles a person can scan:
//   - cues:    the block contains an obligation word, a limit or a number ("must", "no more than", "22:00", "15%")
//   - repeats: most of its wording already appears in a cited block (the original said it twice)
//   - other:   the rest
// The piles are produced by patterns and overlap counts. They guide where a person looks first; they do not decide
// what matters. Nothing here is a judgement about meaning (that is the completeness check by a second agent).
import fs from 'node:fs';
import path from 'node:path';
import { sha256 } from './fs-safe.mjs';
import { segmentBody, wordCount, plainText } from './claims.mjs';
import { parseFootnotes, parseCitation, createResolver, quoteSegments, normWs } from './citations.mjs';
import { loadManifest, loadLocal } from './workspace.mjs';
import { workHash, leftOutFile } from './work.mjs';

const CUE = /\b(must|shall|should|required?|requirements?|never|cannot|can't|may not|only|at least|at most|no more than|no less than|unless|except|within|between|before|after|maximum|minimum|limit|deadline|not allowed|forbidden|prohibited|mandatory)\b|\b\d+(?:\.\d+)?\s*(?:%|ms|s|sec|secs|seconds?|minutes?|mins?|hours?|hrs?|days?|weeks?|months?|chars?|characters|items?|times|retries|attempts|users?|orders?|\$|€|£)\b|\b\d{1,2}:\d{2}\b|[$€£]\s?\d/i;

const shingles = (text, n = 4) => {
  const w = normWs(plainText(text)).toLowerCase().replace(/[^a-z0-9 ]+/g, ' ').split(/\s+/).filter(Boolean);
  const out = new Set();
  for (let i = 0; i + n <= w.length; i++) out.add(w.slice(i, i + n).join(' '));
  return out;
};

export function originalFile(ws, manifest, id) {
  const src = manifest.sources.find((s) => s.id === id);
  if (!src) return { problem: `source "${id}" is not in sources/manifest.yaml` };
  const rel = src.normalized ?? `sources/normalized/${id}.md`;
  const abs = path.resolve(ws, rel);
  if (!abs.startsWith(path.resolve(ws, 'sources', 'normalized') + path.sep) || !fs.existsSync(abs)) return { problem: `${rel} does not exist; ingest "${id}" first` };
  return { rel, text: fs.readFileSync(abs, 'utf8'), src };
}

/** Compute which blocks of the original an artifact cites. Returns { problems } or the full result. */
export function computeLeftOut(ws, artifact) {
  const problems = [];
  const id = artifact.data?.derived_from;
  if (!id) return { problems: ['the artifact has no derived_from, so there is no original to compare it with'] };
  const manifest = loadManifest(ws);
  const orig = originalFile(ws, manifest, id);
  if (orig.problem) return { problems: [orig.problem] };
  const lines = orig.text.replace(/\r\n?/g, '\n').split('\n');
  // the front matter and the adapter's reading note are the tool's, not the original's content
  const fmEnd = lines[0] === '---' ? lines.indexOf('---', 1) + 1 : 0;
  const blocks = segmentBody(orig.text.replace(/\r\n?/g, '\n'), 1).units
    .filter((u) => u.line > fmEnd && !/^(?:>\s*)?\*{0,2}Reading note:/i.test(u.text.trim()))
    .map((u, i) => ({ n: i + 1, start: u.line, end: u.endLine, text: u.kind === 'code' ? u.codeText ?? u.text : u.text, kind: u.kind, section: u.section, cited: false }));

  const resolver = createResolver(ws, manifest, loadLocal(ws));
  const { defs } = parseFootnotes(artifact.body, artifact.bodyStartLine);
  const citedTexts = [];
  for (const def of defs) {
    const p = parseCitation(def.text);
    if (p.error) { problems.push(`[^${def.id}] is malformed: ${p.error}`); continue; }
    if (p.cit.source !== id) continue;
    const res = resolver.resolve(p.cit);
    if (res.status !== 'ok') { problems.push(`[^${def.id}] does not resolve${res.msg ? `: ${res.msg}` : ''}`); continue; }
    const hits = blocks.filter((b) => b.start <= res.endLine && b.end >= res.startLine);
    let marked = p.cit.quote ? hits.filter((b) => quoteSegments(p.cit.quote).some((s) => normWs(b.text).includes(s))) : hits;
    if (!marked.length) marked = hits;
    for (const b of marked) { b.cited = true; citedTexts.push(b.text); }
  }
  if (problems.length) return { problems };

  const citedShingles = new Set();
  for (const t of citedTexts) for (const s of shingles(t)) citedShingles.add(s);
  const piles = { cues: [], repeats: [], other: [] };
  for (const b of blocks.filter((x) => !x.cited)) {
    const sh = shingles(b.text);
    const overlap = sh.size ? [...sh].filter((s) => citedShingles.has(s)).length / sh.size : 0;
    if (sh.size >= 3 && overlap >= 0.6) piles.repeats.push(b);
    else if (CUE.test(plainText(b.text))) piles.cues.push(b);
    else piles.other.push(b);
  }
  const words = (arr) => arr.reduce((n, b) => n + wordCount(b.text), 0);
  const uncited = blocks.filter((b) => !b.cited);
  return {
    problems, id, rel: orig.rel, lineCount: lines.length, blocks, uncited, piles,
    totals: { blocks: blocks.length, words: words(blocks), cited: blocks.length - uncited.length, uncitedWords: words(uncited) },
    originalHash: sha256(orig.text), artifactHash: workHash(artifact.data, artifact.body),
  };
}

/** A one-line view of a block. For a block that looks like a rule, start at the sentence that does, so a rule buried at the end of a paragraph is not cut off. */
const snip = (b, n = 150, cues = false) => {
  const t = normWs(plainText(b.text));
  let from = 0;
  if (cues && t.length > n) {
    const sentences = t.split(/(?<=[.!?])\s+/);
    const cueG = new RegExp(CUE.source, 'gi');
    let at = 0, best = 0;
    for (const sent of sentences) { const hits = (sent.match(cueG) ?? []).length; if (hits > best) { best = hits; from = at; } at += sent.length + 1; }
  }
  const view = t.slice(from, from + n);
  return `${from > 0 ? '...' : ''}${view}${from + n < t.length ? '...' : ''}`;
};
const where = (b) => (b.start === b.end ? `L${b.start}` : `L${b.start}-${b.end}`);

export const LEFT_OUT_MARK = '<!-- atlas:left-out';

export function renderLeftOut(artifact, r) {
  const t = r.totals;
  const sec = (title, arr) => [`## ${title} (${arr.length})`, '', ...(arr.length ? arr.map((b) => `- ${where(b)}${b.section ? ` (${b.section})` : ''}: ${snip(b, arr === r.piles.cues ? 220 : 150, arr === r.piles.cues)}`) : ['None.']), ''];
  return [
    `# Left out of ${artifact.id}/${artifact.kind}`, '',
    `${LEFT_OUT_MARK} artifact=${r.artifactHash} original=${r.originalHash} - generated by scripts/left-out.mjs from the artifact's citations; do not edit by hand -->`,
    `The original \`${r.id}\` has ${t.blocks} blocks (${t.words} words). The artifact cites ${t.cited}. **${r.uncited.length} blocks (${t.uncitedWords} words) are not cited.** They are sorted by patterns a script can see, not by importance: read the first pile, skim the rest. A person decides whether anything here belongs in the artifact.`, '',
    ...sec('Not cited, and states an obligation, a limit or a number', r.piles.cues),
    ...sec('Not cited, and repeats wording that is cited', r.piles.repeats),
    ...sec('Not cited, other', r.piles.other),
  ].join('\n');
}

/** { state: 'missing'|'stale'|'current', ... } for the left-out-<artifact>.md next to an artifact. */
export function leftOutState(ws, artifact) {
  const file = path.join(ws, 'work', artifact.id, leftOutFile(artifact.file));
  if (!fs.existsSync(file)) return { state: 'missing' };
  const text = fs.readFileSync(file, 'utf8');
  const m = /<!-- atlas:left-out artifact=([0-9a-f]{64}) original=([0-9a-f]{64})/.exec(text);
  if (!m) return { state: 'stale', why: 'the list has no generator header' };
  const r = computeLeftOut(ws, artifact);
  if (r.problems.length) return { state: 'stale', why: r.problems[0] };
  if (m[1] !== r.artifactHash || m[2] !== r.originalHash) return { state: 'stale', why: 'the artifact or its original changed since it was generated' };
  if (text !== renderLeftOut(artifact, r)) return { state: 'stale', why: 'the list was edited by hand' };
  return { state: 'current', result: r };
}
