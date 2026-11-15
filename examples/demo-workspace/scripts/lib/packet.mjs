// The verification packet: everything an independent checker needs about one page and nothing else.
// For each statement, the cited source text itself (resolved by a script, not remembered by the writer);
// for each diagram box and arrow, the statements that are supposed to back it.
// The packet is deterministic (no timestamps) so verify-stamp can rebuild it and confirm that a
// report was written for exactly this page text and these sources.
import fs from 'node:fs';
import path from 'node:path';
import { loadConfig, loadManifest, loadLocal, groundingMode } from './workspace.mjs';
import { splitFrontmatter } from './frontmatter.mjs';
import { parseFootnotes, parseCitation, createResolver } from './citations.mjs';
import { segmentBody, needsCitation, plainText } from './claims.mjs';
import { diagramModel, mentions } from './diagram-model.mjs';
import { diagramType } from './mermaid.mjs';
import { contentHash } from './status.mjs';
import { sha256 } from './fs-safe.mjs';
import { resolveLifecycle, parseArtifactFileName } from './lifecycle.mjs';
import { workHash, mustCite } from './work.mjs';
import { computeLeftOut } from './left-out.mjs';

const CONTEXT = 2;

function numbered(all, start, end) {
  const from = Math.max(1, start - CONTEXT);
  const to = Math.min(all.length, end + CONTEXT);
  const out = [];
  for (let n = from; n <= to; n++) out.push(`${n >= start && n <= end ? '>' : ' '} ${String(n).padStart(4)} | ${all[n - 1]}`);
  return out.join('\n');
}

function citationLabel(cit) {
  const where = cit.kind === 'code' ? `${cit.path}:${cit.start}-${cit.end}` : cit.kind === 'lines' ? `L${cit.start}-${cit.end}` : cit.kind === 'pr' ? `#${cit.pr}` : `@${cit.ts}`;
  return `[${cit.source}${cit.commit ? `@${cit.commit}` : ''}] ${where}${cit.quote ? ` "${cit.quote}"` : ''}`;
}

/** Returns { text, ids, sha, problems }. problems is non-empty when a packet cannot be built (uncited statements, unresolved citations). */
export function buildPacket(ws, pageRel) {
  const abs = path.join(ws, pageRel);
  const source = fs.readFileSync(abs, 'utf8');
  const { data, body, bodyStartLine } = splitFrontmatter(source);
  const problems = [];
  if (!data) return { problems: [`${pageRel} has no frontmatter`] };
  if (data.status === 'placeholder') return { problems: [`${pageRel} is a placeholder; there is nothing to verify`] };
  const config = loadConfig(ws, { check: false });
  const isWork = pageRel.startsWith('work/');
  let kindDef = null;
  if (isWork) {
    const lc = resolveLifecycle(config);
    const k = parseArtifactFileName(lc, pageRel.split('/').pop());
    kindDef = k ? lc.kinds[k.kind] : null;
    if (!kindDef) return { problems: [`${pageRel} is not an artifact of a known kind`] };
  }
  const hashOf = () => (isWork ? workHash(data, body) : contentHash(data, body));
  const manifest = loadManifest(ws);
  const resolver = createResolver(ws, manifest, loadLocal(ws));
  const { defs } = parseFootnotes(body, bodyStartLine);
  const cits = new Map();
  for (const def of defs) {
    const r = parseCitation(def.text);
    if (r.error) { problems.push(`[^${def.id}] is malformed: ${r.error}`); continue; }
    const res = resolver.resolve(r.cit, { pageCommit: data.verified_at?.commit });
    if (res.status === 'unchecked') problems.push(`[^${def.id}] cannot be read here: ${res.reason}. Verification needs the cited text, so register a clone in .atlas/local.yaml`);
    else if (res.status === 'error') problems.push(`[^${def.id}] ${res.msg}. Fix it (run node scripts/lint-kb.mjs) before verifying`);
    else cits.set(def.id, { cit: r.cit, res });
  }

  const seg = segmentBody(body, bodyStartLine);
  const questionsPage = pageRel === 'kb/open-questions.md';
  const claims = [];
  for (const u of seg.units) {
    const uncited = isWork ? mustCite(kindDef, typeof data.derived_from === 'string', u) : needsCitation(u, { summary: data.summary, questionsPage });
    if (uncited) { problems.push(`line ${u.line}: statement has no citation ("${plainText(u.text).slice(0, 60)}"). Run lint-${isWork ? 'work' : 'kb'} first`); continue; }
    if (u.refs.length) claims.push(u);
  }
  if (problems.length) return { problems };

  const lines = [];
  const ids = [];
  const claimId = new Map();
  lines.push(`# Verification packet for ${pageRel}`, '');
  lines.push(`Page title: ${data.title}`);
  lines.push(`Page content hash: ${hashOf()}`);
  if (isWork) lines.push(`Artifact kind: ${data.kind}${data.derived_from ? `; a slim version of the original "${data.derived_from}", so every line must be stated by the passage it cites` : ''}. Sections that are an agent's proposal (${(kindDef.proposal_sections ?? []).join(', ') || 'none'}) are not judged here.`);
  else lines.push(`Strict inference mode: ${groundingMode(config) === 'forbid' ? 'on (the page must contain no inferred statements)' : 'off (inferred statements are allowed if labelled)'}`);
  lines.push('', 'Judge each item below against the source text shown with it, and nothing else. Item ids are in the headings.', '');

  if (data.summary) {
    lines.push('## S1 - the one-line summary', '');
    lines.push(`Statement: ${data.summary}`, '');
    lines.push('This line has no citation of its own. It is supported only if everything it asserts is stated by the statements C1... below.', '');
    ids.push('S1');
  }

  claims.forEach((u, i) => {
    const id = `C${i + 1}`;
    claimId.set(u, id);
    ids.push(id);
    lines.push(`## ${id} - ${u.kind}, page line ${u.line}`, '');
    lines.push('Statement:', '', ...u.text.split('\n').map((l) => `    ${l}`), '');
    if (/\*\*\s*Inferred\b/i.test(u.text)) lines.push('NOTE: this statement is labelled "Inferred". In strict mode that is itself a failure.', '');
    for (const ref of u.refs) {
      const c = cits.get(ref);
      lines.push(`Citation [^${ref}]: ${citationLabel(c.cit)}`);
      lines.push(`Trust tier of this source: ${manifest.sources.find((s) => s.id === c.cit.source)?.trust ?? 'a file in this workspace'}`);
      lines.push('Source text (cited lines marked with ">", surrounding lines for context):', '', '```');
      if (c.res.all) lines.push(numbered(c.res.all, c.res.startLine, c.res.endLine));
      else lines.push(c.res.text);
      lines.push('```', '');
    }
  });

  seg.diagrams.forEach((dg, di) => {
    if (!dg.closed) return;
    const model = diagramModel(dg.text);
    const type = diagramType(dg.text).raw;
    const n = di + 1;
    lines.push(`## Diagram ${n} - ${type}, page line ${dg.line}`, '', 'Diagram source:', '', '```mermaid', dg.text, '```', '');
    lines.push('Every box, arrow, grouping and annotation is a claim. The "Named by" lists below come from simple word matching and are only pointers: an element may be backed by any statement on this page (the wording can differ, for example singular and plural), so read all the C items before deciding that nothing backs it. Then judge it against the statement(s) that do, and through them the source text above.', '');
    if (!model) { lines.push('(this diagram type is not read automatically: judge the whole diagram as one item, D' + n + '.x1)', ''); ids.push(`D${n}.x1`); return; }
    const backing = (labelFor) => claims.filter((u) => labelFor.every((l) => mentions(u.text, l))).map((u) => claimId.get(u));
    const nodeLabel = (id) => model.nodes.get(id)?.label ?? id;
    let k = 0;
    for (const nd of model.nodes.values()) {
      const eid = `D${n}.n${++k}`;
      ids.push(eid);
      lines.push(`### ${eid} - box "${nd.label}"`, `Named by: ${backing([nd.label]).join(', ') || '(none)'}`, '');
    }
    k = 0;
    for (const e of model.edges) {
      const eid = `D${n}.e${++k}`;
      ids.push(eid);
      const ends = [e.from, e.to].filter((x) => x !== '[*]').map(nodeLabel);
      lines.push(`### ${eid} - arrow "${e.from === '[*]' ? 'start' : nodeLabel(e.from)}" -> "${e.to === '[*]' ? 'end' : nodeLabel(e.to)}"${e.label ? `, labelled "${e.label}"` : ''}`, `Direction matters. Naming both ends: ${backing(ends).join(', ') || '(none)'}`, '');
    }
    k = 0;
    for (const g of model.groups) { const eid = `D${n}.g${++k}`; ids.push(eid); lines.push(`### ${eid} - grouping box "${g}"`, 'A grouping asserts that what is inside belongs together (for example "in this repository"). Judge that.', ''); }
    k = 0;
    for (const t of [...model.notes, ...model.attrs]) { const eid = `D${n}.x${++k}`; ids.push(eid); lines.push(`### ${eid} - annotation "${t}"`, ''); }
    for (const u of model.unparsed) { const eid = `D${n}.x${++k}`; ids.push(eid); lines.push(`### ${eid} - diagram line that could not be read automatically: ${u}`, ''); }
  });

  lines.push('## How to answer', '', 'Write a JSON report with one result per id above, exactly these ids:', '', '```json',
    JSON.stringify({ page: pageRel, packet_sha256: '<copy from the first line of this packet>', verifier: '<your name and model>', results: ids.map((id) => ({ id, verdict: 'supported | partly supported | not supported', note: 'required unless supported: say what is wrong, quoting the source' })) }, null, 2), '```', '');

  const bodyText = lines.join('\n');
  const sha = sha256(bodyText);
  return { text: `<!-- packet_sha256: ${sha} -->\n${bodyText}`, ids, sha, problems: [] };
}

export const COMPLETENESS_VERDICTS = ['covered', 'not relevant', 'missing'];

/**
 * The completeness packet for a slim artifact: the artifact itself, then every block of its original that it does
 * not cite, each to be judged as covered / not relevant / missing. Same deterministic hash discipline as buildPacket.
 */
export function buildCompletenessPacket(ws, rel) {
  const text0 = fs.readFileSync(path.join(ws, rel), 'utf8');
  const { data, body, bodyStartLine } = splitFrontmatter(text0);
  if (!data?.derived_from) return { problems: [`${rel} has no derived_from, so there is no original to check it against`] };
  const lc = resolveLifecycle(loadConfig(ws, { check: false }));
  const a = { rel, id: rel.split('/')[1], data, body, bodyStartLine };
  const r = computeLeftOut(ws, a);
  if (r.problems.length) return { problems: r.problems.map((p) => `${p}. Fix it (run node scripts/lint-work.mjs) before checking completeness`) };
  void lc;
  const ids = r.uncited.map((b) => `B${b.n}`);
  const lines = [
    `# Completeness packet for ${rel}`, '',
    `Artifact: ${data.title}`,
    `Artifact content hash: ${workHash(data, body)}`,
    `Original: "${r.id}" (${r.rel}), ${r.totals.blocks} blocks; the artifact cites ${r.totals.cited} of them. ${r.uncited.length} are not cited and are listed below.`, '',
    'The artifact below is a short version of a long original. Every line of it cites the original. Your job is the opposite',
    'direction: for each block of the original that the artifact does NOT cite, decide whether dropping it lost something.', '',
    'Verdicts, per block:',
    '- covered: the artifact already says this (name the artifact line that does)',
    '- not relevant: the block adds no rule, limit, number, condition, exception, actor, ordering, scope or acceptance condition (background, repetition, boilerplate, aspiration). Say in a few words why',
    '- missing: the block states something that changes what is built, who it is for, what is out of scope, or when it is done, and the artifact does not say it',
    'When unsure between "not relevant" and "missing", choose "missing": the owner can dismiss it, but cannot recover what nobody flagged.',
    'Do not add requirements of your own, do not judge whether the original is right, and do not edit anything.', '',
    '## The artifact', '', '```markdown', body.replace(/<!-- atlas:status[\s\S]*?<!-- \/atlas:status -->\n?/, '').trim(), '```', '',
  ];
  for (const b of r.uncited) {
    lines.push(`## B${b.n} - original lines ${b.start === b.end ? b.start : `${b.start}-${b.end}`}${b.section ? `, under "${b.section}"` : ''}`, '', ...b.text.split('\n').map((l) => `    ${l}`), '');
  }
  lines.push('## How to answer', '', 'Write a JSON report with one result per block id above, exactly these ids:', '', '```json',
    JSON.stringify({ page: rel, packet_sha256: '<copy from the first line of this packet>', verifier: '<your name and model>', results: ids.map((id) => ({ id, verdict: 'covered | not relevant | missing', note: 'required for every verdict: the artifact line, or the reason, or what is missing' })) }, null, 2), '```', '');
  const bodyText = lines.join('\n');
  const sha = sha256(bodyText);
  return { text: `<!-- packet_sha256: ${sha} -->\n${bodyText}`, ids, sha, problems: [] };
}
