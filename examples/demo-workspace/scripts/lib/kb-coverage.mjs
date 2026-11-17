import fs from 'node:fs';
import path from 'node:path';
import { loadManifest } from './workspace.mjs';
import { splitFrontmatter } from './frontmatter.mjs';
import { listPages } from './kb.mjs';
import { parseFootnotes, parseCitation } from './citations.mjs';
import { loadInventory, inventoryTruncationWarnings, formatInventoryTruncationWarnings } from './repo-inventory.mjs';
import { HIGH_VALUE_INVENTORY_KINDS } from './high-value-kinds.mjs';

export { HIGH_VALUE_INVENTORY_KINDS };

export function lineRangeOverlap(a0, a1, b0, b1) {
  return a0 <= b1 && b0 <= a1;
}

/**
 * Inventory item is cited when kb/roles has a code citation for the same repo id and path
 * whose line range overlaps [start,end]. Commit sha on the citation is ignored for coverage
 * (stale sha is counted optionally as stale_cited).
 */
export function inventoryItemCited(item, codeCites) {
  let stale = false;
  let hit = false;
  for (const c of codeCites) {
    if (c.source !== item.repo || c.path !== item.path) continue;
    if (!lineRangeOverlap(c.start, c.end, item.start, item.end)) continue;
    hit = true;
    if (c.commit && item.commit && c.commit !== item.commit) stale = true;
  }
  return { cited: hit, stale_cited: hit && stale };
}

function countLines(text) {
  return String(text ?? '').replace(/\r\n?/g, '\n').split('\n').length;
}

function collectCitations(ws) {
  const pages = [
    ...listPages(ws).filter((p) => !p.error).map((p) => ({ rel: p.rel, body: p.body, bodyStart: p.bodyStartLine })),
  ];
  const rolesDir = path.join(ws, 'roles');
  if (fs.existsSync(rolesDir)) {
    for (const f of fs.readdirSync(rolesDir).filter((n) => n.endsWith('.md'))) {
      const abs = path.join(rolesDir, f);
      const text = fs.readFileSync(abs, 'utf8');
      const { body, bodyStartLine } = splitFrontmatter(text);
      pages.push({ rel: `roles/${f}`, body, bodyStart: bodyStartLine });
    }
  }
  const codeCites = [];
  const lineCites = new Map();
  for (const page of pages) {
    const { defs } = parseFootnotes(page.body, page.bodyStart);
    for (const d of defs) {
      const parsed = parseCitation(d.text);
      if (parsed.error || !parsed.cit) continue;
      const cit = parsed.cit;
      if (cit.kind === 'code') {
        codeCites.push({ ...cit, page: page.rel, line: d.line });
      } else if (cit.kind === 'lines') {
        const arr = lineCites.get(cit.source) ?? [];
        for (let ln = cit.start; ln <= cit.end; ln++) arr.push(ln);
        lineCites.set(cit.source, arr);
      }
    }
  }
  return { codeCites, lineCites };
}

export function computeCoverage(ws) {
  const manifest = loadManifest(ws);
  const { codeCites, lineCites } = collectCitations(ws);
  const perSource = [];

  for (const src of manifest.sources) {
    if (src.type !== 'repo') {
      const rel = src.normalized ?? `sources/normalized/${src.id}.md`;
      const file = path.join(ws, rel);
      if (!fs.existsSync(file)) continue;
      const { body } = splitFrontmatter(fs.readFileSync(file, 'utf8'));
      const total = countLines(body);
      const citedSet = new Set(lineCites.get(src.id) ?? []);
      const cited = [...citedSet].filter((n) => n >= 1 && n <= total).length;
      perSource.push({
        id: src.id,
        type: src.type,
        lines_cited: cited,
        lines_total: total,
        pct: total ? Math.round((cited / total) * 1000) / 10 : 0,
      });
      continue;
    }
    const doc = loadInventory(ws, src.id);
    if (!doc) {
      perSource.push({ id: src.id, type: 'repo', status: 'no-inventory', items_total: 0, items_cited: 0, pct: 0 });
      continue;
    }
    const repoCites = codeCites.filter((c) => c.source === src.id);
    const byKind = {};
    const citedByKind = {};
    const uncited = [];
    const uncitedHigh = [];
    let staleCited = 0;
    for (const it of doc.items ?? []) {
      byKind[it.kind] = (byKind[it.kind] ?? 0) + 1;
      const { cited, stale_cited: stale } = inventoryItemCited(it, repoCites);
      if (cited) {
        citedByKind[it.kind] = (citedByKind[it.kind] ?? 0) + 1;
        if (stale) staleCited++;
      } else {
        uncited.push(it);
        if (HIGH_VALUE_INVENTORY_KINDS.includes(it.kind)) uncitedHigh.push(it);
      }
    }
    const total = (doc.items ?? []).length;
    const cited = total - uncited.length;
    const sortUncited = (a, b) => a.kind.localeCompare(b.kind) || a.path.localeCompare(b.path);
    uncitedHigh.sort(sortUncited);
    uncited.sort(sortUncited);
    const topUncited = [...uncitedHigh, ...uncited.filter((u) => !HIGH_VALUE_INVENTORY_KINDS.includes(u.kind))].slice(0, 15);
    perSource.push({
      id: src.id,
      type: 'repo',
      items_total: total,
      items_cited: cited,
      stale_cited: staleCited,
      pct: total ? Math.round((cited / total) * 1000) / 10 : 0,
      by_kind: byKind,
      cited_by_kind: citedByKind,
      top_uncited: topUncited.map((it) => `${it.path}:${it.start}-${it.end} (${it.kind}) ${it.name}`),
    });
  }

  const docSources = perSource.filter((s) => s.type !== 'repo');
  const repoSources = perSource.filter((s) => s.type === 'repo');
  const docLinesTotal = docSources.reduce((n, s) => n + (s.lines_total ?? 0), 0);
  const docLinesCited = docSources.reduce((n, s) => n + (s.lines_cited ?? 0), 0);
  const invTotal = repoSources.reduce((n, s) => n + (s.items_total ?? 0), 0);
  const invCited = repoSources.reduce((n, s) => n + (s.items_cited ?? 0), 0);

  const high = aggregateHighValueKinds(perSource);
  return {
    sources: perSource,
    total: {
      doc_lines_cited: docLinesCited,
      doc_lines_total: docLinesTotal,
      doc_pct: docLinesTotal ? Math.round((docLinesCited / docLinesTotal) * 1000) / 10 : 0,
      inventory_items_cited: invCited,
      inventory_items_total: invTotal,
      inventory_pct: invTotal ? Math.round((invCited / invTotal) * 1000) / 10 : 0,
      high_value_kinds: high,
    },
  };
}

export function aggregateHighValueKinds(sources) {
  const high = {};
  for (const s of sources ?? []) {
    if (s.type !== 'repo' || !s.by_kind) continue;
    for (const k of HIGH_VALUE_INVENTORY_KINDS) {
      const tot = s.by_kind[k] ?? 0;
      if (!tot) continue;
      high[k] ??= { cited: 0, total: 0 };
      high[k].total += tot;
      high[k].cited += s.cited_by_kind?.[k] ?? 0;
    }
  }
  return high;
}

export function kindPct(cited, total) {
  return total ? Math.round((cited / total) * 1000) / 10 : 0;
}

/** --min threshold: every high-value kind with items must meet pct, or list as gap (informational totals ignored). */
export function highValueThresholdStatus(report, threshold) {
  const kinds = report?.total?.high_value_kinds ?? aggregateHighValueKinds(report?.sources);
  const gaps = [];
  for (const k of HIGH_VALUE_INVENTORY_KINDS) {
    const row = kinds[k];
    if (!row?.total) continue;
    const pct = kindPct(row.cited, row.total);
    if (pct < threshold) gaps.push({ kind: k, cited: row.cited, total: row.total, pct });
  }
  return { kinds, gaps, met: gaps.length === 0 };
}

function kindCoverageLines(byKind, citedByKind) {
  return Object.keys(byKind ?? {})
    .sort((a, b) => (byKind[b] - byKind[a]) || a.localeCompare(b))
    .map((k) => `${k}: ${citedByKind?.[k] ?? 0}/${byKind[k]}`)
    .join(', ');
}

export function renderCoverage(report, ws) {
  const lines = [];
  lines.push('Knowledge-base coverage (citations in kb/ and roles/)');
  const trunc = ws ? inventoryTruncationWarnings(ws) : [];
  if (trunc.length) lines.push(...formatInventoryTruncationWarnings(trunc), '');
  lines.push(`  Rule: repo inventory items count as cited when a code citation overlaps the item path and line range (commit may differ).`);
  lines.push(`  Informational (no pass/fail): document lines ${report.total.doc_pct}% cited; all inventory items ${report.total.inventory_pct}% cited.`);
  lines.push(`  Completion threshold (--min) applies only to high-value kinds: ${HIGH_VALUE_INVENTORY_KINDS.join(', ')}.`);
  const hv = report.total.high_value_kinds ?? aggregateHighValueKinds(report.sources);
  const parts = Object.keys(hv).sort().map((k) => `${k}: ${hv[k].cited}/${hv[k].total} (${kindPct(hv[k].cited, hv[k].total)}%)`);
  if (parts.length) lines.push(`  High-value kinds (cited/total): ${parts.join('; ')}`);
  lines.push('');
  for (const s of report.sources) {
    if (s.type === 'repo') {
      lines.push(`  ${s.id} (repo): ${s.items_cited}/${s.items_total} items (${s.pct}%)${s.status === 'no-inventory' ? ' [no inventory file]' : ''}`);
      if (s.stale_cited) lines.push(`    (citations on older commit: ${s.stale_cited})`);
      if (s.by_kind) lines.push(`    by kind (cited/total): ${kindCoverageLines(s.by_kind, s.cited_by_kind)}`);
      for (const u of s.top_uncited ?? []) lines.push(`    uncited: ${u}`);
    } else {
      lines.push(`  ${s.id} (${s.type}): ${s.lines_cited}/${s.lines_total} lines (${s.pct}%)`);
    }
  }
  return lines.join('\n');
}

export function coverageSummaryLine(ws) {
  const report = computeCoverage(ws);
  const t = report.total;
  if (!t.doc_lines_total && !t.inventory_items_total) return null;
  let line = `KB coverage: informational docs ${t.doc_pct}% lines, inventory ${t.inventory_pct}% items; completion uses high-value kinds only (run ${'aik coverage'} for detail)`;
  const trunc = inventoryTruncationWarnings(ws);
  if (trunc.length) line += `; WARNING: ${trunc.length} repo inventory(ies) truncated — run aik coverage`;
  return line;
}