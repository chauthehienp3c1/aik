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
    if (needsCitation(u, { summary: data.summary, questionsPage })) { problems.push(`line ${u.line}: statement has no citation ("${plainText(u.text).slice(0, 60)}"). Run lint-kb first`); continue; }
    if (u.refs.length) claims.push(u);
  }
  if (problems.length) return { problems };

  const lines = [];
  const ids = [];
  const claimId = new Map();
  lines.push(`# Verification packet for ${pageRel}`, '');
  lines.push(`Page title: ${data.title}`);
  lines.push(`Page content hash: ${contentHash(data, body)}`);
  lines.push(`Strict inference mode: ${groundingMode(config) === 'forbid' ? 'on (the page must contain no inferred statements)' : 'off (inferred statements are allowed if labelled)'}`);
  lines.push('', 'Judge each item below against the source text shown with it, and nothing else. Item ids are in the headings.', '');

  lines.push('## S1 - the one-line summary', '');
  lines.push(`Statement: ${data.summary}`, '');
  lines.push('This line has no citation of its own. It is supported only if everything it asserts is stated by the statements C1... below.', '');
  ids.push('S1');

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
      lines.push(`Trust tier of this source: ${manifest.sources.find((s) => s.id === c.cit.source)?.trust}`);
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
