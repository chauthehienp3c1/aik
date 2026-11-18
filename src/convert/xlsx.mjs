// Excel (.xlsx / .xlsm) -> Markdown with exceljs. Every sheet becomes its own section and its cells a Markdown table.
// Formulas are shown as their last calculated value. Charts, pictures, cell comments, merged ranges and macros are counted and reported.
import { need, mdTable, plural, frame } from './util.mjs';

const MAX_ROWS = 50000;
const MAX_COLS = 200;

/** A cell as text: dates as ISO dates, formulas as their result, rich text and links as plain text. */
function text(v) {
  if (v === null || v === undefined) return '';
  if (v instanceof Date) {
    const iso = v.toISOString();
    return iso.endsWith('T00:00:00.000Z') ? iso.slice(0, 10) : iso.slice(0, 19) + 'Z';
  }
  if (typeof v === 'object') {
    if (Array.isArray(v.richText)) return v.richText.map((r) => r.text).join('');
    if ('formula' in v || 'sharedFormula' in v) return text(v.result);
    if ('hyperlink' in v) return v.text && typeof v.text === 'object' ? text(v.text) : v.text && v.text !== v.hyperlink ? `[${v.text}](${v.hyperlink})` : String(v.hyperlink);
    if ('error' in v) return String(v.error);
    if ('text' in v) return String(v.text);
    return '';
  }
  return String(v);
}

export async function convertXlsx({ name, buffer }) {
  const ExcelJS = await need('exceljs');
  const Workbook = (ExcelJS.default ?? ExcelJS).Workbook;
  const wb = new Workbook();
  await wb.xlsx.load(buffer);
  const sections = [];
  const gaps = [];
  const notes = [];
  let comments = 0;
  let images = 0;
  let merged = 0;
  let sheets = 0;
  for (const ws of wb.worksheets) {
    sheets += 1;
    const rows = [];
    let width = 0;
    let truncated = false;
    ws.eachRow({ includeEmpty: false }, (row, n) => {
      if (rows.length >= MAX_ROWS) { truncated = true; return; }
      const cells = [];
      row.eachCell({ includeEmpty: true }, (c, col) => {
        if (col > MAX_COLS) return;
        if (c.note) comments += 1;
        cells[col - 1] = text(c.value);
      });
      for (let i = 0; i < cells.length; i++) cells[i] ??= '';
      while (cells.length && cells[cells.length - 1] === '') cells.pop();
      if (!cells.length) return;
      width = Math.max(width, cells.length);
      rows.push(cells);
      void n;
    });
    const hidden = ws.state && ws.state !== 'visible';
    const label = `${ws.name}${hidden ? ' (hidden sheet)' : ''}`;
    if (hidden) notes.push(`sheet "${ws.name}" is hidden in the workbook; it was read like the others`);
    if (truncated) gaps.push(`sheet "${ws.name}": only the first ${MAX_ROWS} rows were read`);
    if (width >= MAX_COLS) gaps.push(`sheet "${ws.name}": only the first ${MAX_COLS} columns were read`);
    merged += (ws.model?.merges ?? []).length;
    images += ws.getImages().length;
    sections.push(`## Sheet: ${label}\n\n${rows.length ? mdTable(rows) : '(empty sheet)'}`);
  }
  if (merged) gaps.push(`${plural(merged, 'merged range')}: a merged value may be repeated in each cell it covers`);
  if (images) gaps.push(`${plural(images, 'picture')} not read (text inside pictures is not extracted)`);
  if (comments) gaps.push(`${plural(comments, 'cell comment')} not read`);
  const pkg = await (async () => {
    try {
      const { unzipSync } = await need('fflate');
      const names = Object.keys(unzipSync(new Uint8Array(buffer), { filter: (f) => /^xl\/(charts\/chart[^/]*\.xml|vbaProject\.bin)$/.test(f.name) }));
      return { charts: names.filter((n) => n.startsWith('xl/charts/')).length, macros: names.includes('xl/vbaProject.bin') };
    } catch { return { charts: 0, macros: false }; }
  })();
  if (pkg.charts) gaps.push(`${plural(pkg.charts, 'chart')} not read (the numbers behind a chart are in the sheet, the picture is not)`);
  if (pkg.macros) gaps.push('macros (VBA code) not read');
  if (!sheets) return { name, format: 'xlsx', status: 'not-read', why: 'the workbook has no sheets', meta: {}, gaps, notes };
  return {
    name, format: 'xlsx', status: 'converted', meta: { label: 'Excel workbook', sheets }, gaps, notes,
    markdown: frame({ name, label: `Excel workbook, ${plural(sheets, 'sheet')}`, title: null, body: sections.join('\n\n'), gaps }),
  };
}
