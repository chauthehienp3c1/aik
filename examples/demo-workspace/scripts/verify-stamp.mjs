#!/usr/bin/env node
// Record that a second agent checked a page: only if its report covers every item in the page's
// packet and every verdict is "supported". The record carries a hash of the page text, so editing the
// page afterwards makes the record show as out of date.
import fs from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { isMain, safeJoin, today } from './lib/fs-safe.mjs';
import { resolveWorkspace } from './lib/workspace.mjs';
import { buildPacket, buildCompletenessPacket, COMPLETENESS_VERDICTS } from './lib/packet.mjs';
import { splitFrontmatter } from './lib/frontmatter.mjs';
import { contentHash, setFrontmatterBlock } from './lib/status.mjs';
import { workHash } from './lib/work.mjs';
import { syncStatus } from './sync-status.mjs';
import { writeIndex } from './build-index.mjs';
import { cliUsage } from './lib/cli-hint.mjs';
import { lockOrExit } from './lib/workspace-lock.mjs';

const USAGE = cliUsage(`Usage: node scripts/verify-stamp.mjs <kb/page.md | work/ID/kind.md> --report <report.json> [--completeness] [--workspace <dir>]

The report is the JSON the verifying agent wrote (format at the bottom of the packet from verify-packet.mjs).
Stamps the page only when: the report is for this exact page text and these sources (packet hash matches),
it has exactly one result for every item, and every verdict is "supported".
With --completeness (slim work artifacts): the report must judge every uncited block of the original, with a note on
each, and none may be "missing" (resolve a missing block by adding it to the artifact, cited, or by the owner deciding it is
out of scope; then rebuild the packet and check again). Records completeness_check.
The writer of a page must not verify it: run the verifier as a separate agent (see the aik-verify skill).`);

const VERDICTS = ['supported', 'partly supported', 'not supported'];

export function stampVerification(ws, pageRel, reportFile, { completeness = false } = {}) {
  const packet = completeness ? buildCompletenessPacket(ws, pageRel) : buildPacket(ws, pageRel);
  if (packet.problems.length) return { ok: false, problems: packet.problems };
  let report;
  try { report = JSON.parse(fs.readFileSync(reportFile, 'utf8')); } catch (e) { return { ok: false, problems: [`cannot read the report: ${e.message}`] }; }
  const problems = [];
  if (report.page !== pageRel) problems.push(`report is for "${report.page}", not ${pageRel}`);
  if (report.packet_sha256 !== packet.sha) problems.push('the report was written for a different packet: the page or its sources changed since the packet was built. Rebuild the packet and verify again');
  if (typeof report.verifier !== 'string' || !report.verifier.trim() || report.verifier.length > 120) problems.push('report.verifier must name the verifying agent and model (a short string)');
  const results = Array.isArray(report.results) ? report.results : [];
  const seen = new Map();
  for (const r of results) {
    if (!r || typeof r.id !== 'string') { problems.push('a result has no id'); continue; }
    if (seen.has(r.id)) problems.push(`duplicate result for ${r.id}`);
    seen.set(r.id, r);
    if (!packet.ids.includes(r.id)) problems.push(`result for unknown item ${r.id}`);
    const allowed = completeness ? COMPLETENESS_VERDICTS : VERDICTS;
    if (!allowed.includes(r.verdict)) problems.push(`${r.id}: verdict must be one of ${allowed.join(', ')}`);
    else if (completeness && !String(r.note ?? '').trim()) problems.push(`${r.id}: every verdict needs a note (the artifact line that covers it, why it is not relevant, or what is missing)`);
    else if (!completeness && r.verdict !== 'supported' && !String(r.note ?? '').trim()) problems.push(`${r.id}: a verdict other than "supported" needs a note saying what is wrong`);
  }
  for (const id of packet.ids) if (!seen.has(id)) problems.push(`no result for ${id}`);
  if (problems.length) return { ok: false, problems };
  const failed = results.filter((r) => (completeness ? r.verdict === 'missing' : r.verdict !== 'supported'));
  if (failed.length) return { ok: false, failed, problems: [] };

  const file = path.join(ws, pageRel);
  const text = fs.readFileSync(file, 'utf8');
  const { data, body } = splitFrontmatter(text);
  const isWork = pageRel.startsWith('work/');
  const hash = isWork ? workHash(data, body) : contentHash(data, body);
  const record = completeness
    ? { verified_by: report.verifier.trim(), date: today(), blocks_judged: packet.ids.length, content_hash: hash }
    : { verified_by: report.verifier.trim(), date: today(), claims_checked: packet.ids.length, content_hash: hash };
  fs.writeFileSync(file, setFrontmatterBlock(text, completeness ? 'completeness_check' : 'verification', record));
  syncStatus(ws);
  writeIndex(ws);
  return { ok: true, record };
}

function main() {
  let args;
  try { args = parseArgs({ options: { workspace: { type: 'string' }, report: { type: 'string' }, completeness: { type: 'boolean' }, help: { type: 'boolean' } }, allowPositionals: true, strict: true }); } catch (e) { console.error(`${e.message}\n\n${USAGE}`); process.exit(1); }
  if (args.values.help || args.positionals.length !== 1 || !args.values.report) { console.log(USAGE); process.exit(args.values.help ? 0 : 1); }
  const ws = resolveWorkspace(args.values.workspace);
  const rel = path.relative(ws, path.resolve(ws, args.positionals[0])).split(path.sep).join('/');
  if (!/^(kb\/.+|work\/[^/]+\/[^/]+)\.md$/.test(rel)) throw new Error('give a page under kb/ or an artifact under work/');
  if (args.values.completeness && !rel.startsWith('work/')) throw new Error('--completeness is for work artifacts');
  const reportFile = safeJoin(ws, path.relative(ws, path.resolve(ws, args.values.report)));
  lockOrExit(ws, 'verify-stamp');
  const r = stampVerification(ws, rel, reportFile, { completeness: args.values.completeness });
  if (!r.ok) {
    if (r.problems.length) console.error(`Not stamped:\n  ${r.problems.join('\n  ')}`);
    for (const f of r.failed ?? []) console.error(`  ${f.id}: ${f.verdict} - ${f.note}`);
    if (r.failed?.length && args.values.completeness) console.error(`\nNot stamped: ${r.failed.length} block(s) of the original may be missing from the artifact. For each, the owner decides: add it to the artifact (cited), or confirm it is out of scope. Then rebuild the packet and check again. Do not stamp around it.`);
    else if (r.failed?.length) console.error(`\nNot stamped: ${r.failed.length} item(s) are not fully supported. Remove each unsupported statement, or turn it into a question in kb/open-questions.md, then verify again. Do not soften and keep it.`);
    process.exit(1);
  }
  console.log(`Stamped ${rel}${args.values.completeness ? ' (completeness)' : ''}: ${r.record.claims_checked ?? r.record.blocks_judged} items checked by ${r.record.verified_by} on ${r.record.date}.`);
}

if (isMain(import.meta.url)) {
  try { main(); } catch (e) { console.error(`error: ${e.message}`); process.exit(1); }
}
