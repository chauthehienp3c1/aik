#!/usr/bin/env node
// Record that a second agent checked a page: only if its report covers every item in the page's
// packet and every verdict is "supported". The record carries a hash of the page text, so editing the
// page afterwards makes the record show as out of date.
import fs from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { isMain, safeJoin, today } from './lib/fs-safe.mjs';
import { resolveWorkspace } from './lib/workspace.mjs';
import { buildPacket } from './lib/packet.mjs';
import { splitFrontmatter } from './lib/frontmatter.mjs';
import { contentHash, setFrontmatterBlock } from './lib/status.mjs';
import { syncStatus } from './sync-status.mjs';
import { writeIndex } from './build-index.mjs';

const USAGE = `Usage: node scripts/verify-stamp.mjs <kb/page.md> --report <report.json> [--workspace <dir>]

The report is the JSON the verifying agent wrote (format at the bottom of the packet from verify-packet.mjs).
Stamps the page only when: the report is for this exact page text and these sources (packet hash matches),
it has exactly one result for every item, and every verdict is "supported".
The writer of a page must not verify it: run the verifier as a separate agent (see the atlas-verify skill).`;

const VERDICTS = ['supported', 'partly supported', 'not supported'];

export function stampVerification(ws, pageRel, reportFile) {
  const packet = buildPacket(ws, pageRel);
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
    if (!VERDICTS.includes(r.verdict)) problems.push(`${r.id}: verdict must be one of ${VERDICTS.join(', ')}`);
    else if (r.verdict !== 'supported' && !String(r.note ?? '').trim()) problems.push(`${r.id}: a verdict other than "supported" needs a note saying what is wrong`);
  }
  for (const id of packet.ids) if (!seen.has(id)) problems.push(`no result for ${id}`);
  if (problems.length) return { ok: false, problems };
  const failed = results.filter((r) => r.verdict !== 'supported');
  if (failed.length) return { ok: false, failed, problems: [] };

  const file = path.join(ws, pageRel);
  const text = fs.readFileSync(file, 'utf8');
  const { data, body } = splitFrontmatter(text);
  const record = { verified_by: report.verifier.trim(), date: today(), claims_checked: packet.ids.length, content_hash: contentHash(data, body) };
  fs.writeFileSync(file, setFrontmatterBlock(text, 'verification', record));
  syncStatus(ws);
  writeIndex(ws);
  return { ok: true, record };
}

function main() {
  let args;
  try { args = parseArgs({ options: { workspace: { type: 'string' }, report: { type: 'string' }, help: { type: 'boolean' } }, allowPositionals: true, strict: true }); } catch (e) { console.error(`${e.message}\n\n${USAGE}`); process.exit(1); }
  if (args.values.help || args.positionals.length !== 1 || !args.values.report) { console.log(USAGE); process.exit(args.values.help ? 0 : 1); }
  const ws = resolveWorkspace(args.values.workspace);
  const rel = path.relative(ws, path.resolve(ws, args.positionals[0])).split(path.sep).join('/');
  if (!/^kb\/.+\.md$/.test(rel)) throw new Error('give a page under kb/');
  const reportFile = safeJoin(ws, path.relative(ws, path.resolve(ws, args.values.report)));
  const r = stampVerification(ws, rel, reportFile);
  if (!r.ok) {
    if (r.problems.length) console.error(`Not stamped:\n  ${r.problems.join('\n  ')}`);
    for (const f of r.failed ?? []) console.error(`  ${f.id}: ${f.verdict} - ${f.note}`);
    if (r.failed?.length) console.error(`\nNot stamped: ${r.failed.length} item(s) are not fully supported. Remove each unsupported statement, or turn it into a question in kb/open-questions.md, then verify again. Do not soften and keep it.`);
    process.exit(1);
  }
  console.log(`Stamped ${rel}: ${r.record.claims_checked} items checked by ${r.record.verified_by} on ${r.record.date}.`);
}

if (isMain(import.meta.url)) {
  try { main(); } catch (e) { console.error(`error: ${e.message}`); process.exit(1); }
}
