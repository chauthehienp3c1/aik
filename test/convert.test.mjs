// The converters (src/convert/): every format keeps its content, and whatever cannot be carried over is reported, never dropped quietly.
import test from 'node:test';
import assert from 'node:assert/strict';
import { zipSync, strToU8 } from 'fflate';
import { convertBytes, makeBudget } from '../src/convert/index.mjs';
import { need, DepsMissing } from '../src/convert/util.mjs';
import unzipper from 'unzipper';
import ExcelJS from 'exceljs';
import { makeDocx, makeXlsx, makeXlsxWithDataBar, makePdf, makeZip, makeUnderstatedZip, makeNestedBomb, HTML_PAGE } from './convert-fixtures.mjs';

const one = async (name, buffer) => {
  const leaves = await convertBytes({ name, buffer });
  assert.equal(leaves.length, 1, `${name}: one leaf`);
  return leaves[0];
};

test('docx: headings, text and the table (as a Markdown table) survive; pictures, comments and header text are reported', async () => {
  const r = await one('overview.docx', makeDocx());
  assert.equal(r.status, 'converted');
  assert.match(r.markdown, /# Payment service overview/);
  assert.match(r.markdown, /Settlement runs every night at 02:00 UTC\./);
  assert.match(r.markdown, /\| Limit \| Amount \|\n\| --- \| --- \|\n\| Daily cap \| 5000 \|\n\| Refund window \| 30 days \|/);
  assert.match(r.markdown, /Owner: the payments team\./);
  assert.ok(r.gaps.some((g) => /1 picture not read/.test(g)), r.gaps.join('; '));
  assert.ok(r.gaps.some((g) => /1 comment not read/.test(g)));
  assert.ok(r.gaps.some((g) => /headers or footers/.test(g)));
  assert.match(r.markdown, /## Not converted \(reported by aik\)/, 'the gaps are written into the Markdown too');
});

test('docx without extras has no gaps', async () => {
  const r = await one('plain.docx', makeDocx({ extras: false }));
  assert.deepEqual(r.gaps, []);
  assert.doesNotMatch(r.markdown, /Not converted/);
});

test('xlsx: every sheet is its own section, cells stay in tables, formulas give their value, dates are dates, pipes are escaped', async () => {
  const r = await one('plan.xlsx', await makeXlsx());
  assert.equal(r.status, 'converted');
  assert.equal(r.meta.sheets, 3);
  assert.match(r.markdown, /## Sheet: Budget\n\n\| Item \| Cost \| Due \|\n\| --- \| --- \| --- \|\n\| Servers \| 1200 \| 2026-11-30 \|\n\| Licences \| 300\.5 \| 2026-12-15 \|\n\| Total \| 1500\.5 \|/);
  assert.match(r.markdown, /## Sheet: People\n\n\| Name \| Role \|\n\| --- \| --- \|\n\| Avery \\\| Chen \| Lead \|/);
  assert.match(r.markdown, /## Sheet: Empty\n\n\(empty sheet\)/);
  assert.ok(r.gaps.some((g) => /1 merged range/.test(g)), r.gaps.join('; '));
});

test('pdf with a text layer: the text is kept per page', async () => {
  const r = await one('notes.pdf', makePdf(['Rotate the signing key every ninety days.', 'Second page: escalate to the platform team.']));
  assert.equal(r.status, 'converted');
  assert.equal(r.meta.pages, 2);
  assert.match(r.markdown, /<!-- page 1 -->\nRotate the signing key every ninety days\./);
  assert.match(r.markdown, /<!-- page 2 -->\nSecond page: escalate to the platform team\./);
  assert.deepEqual(r.gaps, []);
});

test('pdf: a page without text is named in the gaps, and a scanned PDF is not-read with what to do', async () => {
  const some = await one('mixed.pdf', makePdf(['Text on the first page, enough to count.', null, 'Text on the third page, enough to count.']));
  assert.equal(some.status, 'converted');
  assert.ok(some.gaps.some((g) => /1 page without a text layer .*page 2/.test(g)), some.gaps.join('; '));
  const scan = await one('scan.pdf', makePdf([null, null]));
  assert.equal(scan.status, 'not-read');
  assert.match(scan.why, /scanned images/);
  assert.match(scan.why, /OCR/);
  assert.equal(scan.markdown, undefined);
});

test('pdf: bytes that are not a PDF are a failure with a reason, not a crash', async () => {
  const r = await one('fake.pdf', Buffer.from('this is not a pdf'));
  assert.equal(r.status, 'not-read');
  assert.equal(r.failed, true);
  assert.match(r.why, /not a readable PDF/);
});

test('html file: the page text, links, list and table are kept; the picture is reported with its alt text', async () => {
  const r = await one('runbook.html', Buffer.from(HTML_PAGE));
  assert.equal(r.status, 'converted');
  assert.match(r.markdown, /\n# Runbook: restart the queue\n/);
  assert.equal((r.markdown.match(/# Runbook: restart the queue/g) ?? []).length, 1, 'the title is not repeated');
  assert.match(r.markdown, /Restart the queue worker only after draining it\. See \[the drain guide\]\(\/docs\/drain\)\./);
  assert.match(r.markdown, /1\.\s+Stop intake\n2\.\s+Wait for \*\*zero\*\* in-flight jobs/);
  assert.match(r.markdown, /\| Signal \| Meaning \|\n\| --- \| --- \|\n\| depth \| jobs waiting \|/);
  assert.match(r.markdown, /\[Image: queue architecture\]/);
  assert.ok(r.gaps.some((g) => /1 image not read/.test(g)));
  assert.doesNotMatch(r.markdown, /not-a-secret/, 'script text is not page text');
});

test('zip: every file inside is converted by its own rules, nested archives too, and nothing is skipped silently', async () => {
  const leaves = await convertBytes({ name: 'pack.zip', buffer: makeZip() });
  const by = Object.fromEntries(leaves.map((l) => [l.name, l]));
  assert.equal(by['pack.zip/notes/readme.md'].status, 'passthrough');
  assert.equal(by['pack.zip/pages/runbook.html'].status, 'converted');
  assert.match(by['pack.zip/specs/overview.docx'].markdown, /\| Daily cap \| 5000 \|/);
  assert.match(by['pack.zip/inner.zip/deep/inner.pdf'].markdown, /Nested pdf text for the archive test\./);
  const pic = by['pack.zip/images/diagram.png'];
  assert.equal(pic.status, 'not-read');
  assert.match(pic.why, /picture/);
  const note = leaves.find((l) => l.status === 'note');
  assert.match(note.notes[0], /1 hidden or system file .*__MACOSX/);
});

test('zip: entry names that try to leave the archive are flattened, never used as paths', async () => {
  const evil = Buffer.from(zipSync({ '../../escape.md': strToU8('# hello\n'), 'a/../../b.md': strToU8('# b\n') }));
  const leaves = await convertBytes({ name: 'evil.zip', buffer: evil });
  for (const l of leaves) assert.ok(!l.name.includes('..'), l.name);
  assert.deepEqual(leaves.map((l) => l.name).sort(), ['evil.zip/a/b.md', 'evil.zip/escape.md']);
});

test('zip: entries whose names clean to the same name all appear, the later ones with a suffix', async () => {
  const zip = Buffer.from(zipSync({ 'b.md': strToU8('# first\n'), './b.md': strToU8('# second\n'), '../b.md': strToU8('# third\n') }));
  const leaves = await convertBytes({ name: 'dup.zip', buffer: zip });
  assert.deepEqual(leaves.map((l) => l.name).sort(), ['dup.zip/b-2.md', 'dup.zip/b-3.md', 'dup.zip/b.md']);
  const text = leaves.map((l) => l.bytes.toString('utf8')).sort();
  assert.deepEqual(text, ['# first\n', '# second\n', '# third\n']);
});

test('zip: one budget runs through every level; a nested bomb stops inside it and every file left out is named', async () => {
  const bomb = makeNestedBomb({ levels: 3, per: 20, size: 200_000 }); // 3 x 20 x 200 kB unpacked (12 MB) from a few kB
  assert.ok(bomb.length < 100_000);
  const budget = makeBudget({ maxEntries: 30, maxBytes: 3_000_000, maxDepth: 3 });
  const leaves = await convertBytes({ name: 'bomb.zip', buffer: bomb, budget });
  assert.ok(budget.bytes <= 3_000_000, `unpacked ${budget.bytes} bytes`);
  assert.ok(budget.entries <= 30, `${budget.entries} entries`);
  const read = leaves.filter((l) => l.status === 'passthrough' || l.status === 'converted');
  const left = leaves.filter((l) => l.status === 'not-read');
  assert.ok(read.length > 0 && read.length <= 30);
  assert.ok(left.length > 0, 'the files that were not read are named');
  assert.ok(left.every((l) => /limit of (30 files|3 MB unpacked)|levels deep/.test(l.why)), left.map((l) => l.why).join('; '));
  // depth: a budget of two levels does not open the third
  const shallow = await convertBytes({ name: 'bomb.zip', buffer: makeNestedBomb({ levels: 3, per: 1, size: 10 }), budget: makeBudget({ maxDepth: 2 }) });
  assert.ok(shallow.some((l) => /2 levels deep/.test(l.why ?? '')));
});

test('zip: declared sizes that understate the real ones are not trusted, and nothing is cut short quietly', async () => {
  const lying = makeUnderstatedZip({ real: 1_000_000, declared: 100 });
  const whole = await convertBytes({ name: 'lie.zip', buffer: lying, budget: makeBudget({ maxBytes: 10_000_000 }) });
  assert.equal(whole.length, 1);
  assert.equal(whole[0].bytes.length, 1_000_000, 'the real content, not the 100 bytes the header claimed');
  const budget = makeBudget({ maxBytes: 200_000 });
  const cut = await convertBytes({ name: 'lie.zip', buffer: lying, budget });
  assert.equal(cut.length, 1);
  assert.equal(cut[0].status, 'not-read');
  assert.match(cut[0].why, /limit of \d+ MB unpacked/);
  assert.ok(budget.bytes <= 200_000, 'counted from what came out, so it stopped inside the budget');
});

test('html: javascript:, data: and look-alike schemes are removed from links and pictures, with or without a base address', async () => {
  const html = '<p><a href="javascript:alert(1)">a</a> <a href=" JaVa\tScRiPt:alert(2)">b</a> <a href="data:text/html;base64,PHNjcmlwdD4=">c</a> <a href="vbscript:x">d</a> <a href="java&#x09;script:alert(3)">i</a> <a href="&#106;avascript:alert(4)">j</a> <a href="file:///etc/passwd">e</a> <a href="https://example.com/ok">f</a> <a href="mailto:x@example.org">g</a> <a href="/rel/path">h</a> <img src="data:image/png;base64,AAAA" alt="pic"></p>';
  const r = await one('links.html', Buffer.from(html));
  for (const bad of ['javascript', 'JaVa', 'script:', 'data:', 'vbscript', 'file:']) assert.ok(!r.markdown.includes(bad), `${bad} survived: ${r.markdown}`);
  assert.match(r.markdown, /\[f\]\(https:\/\/example\.com\/ok\)/);
  assert.match(r.markdown, /\[g\]\(mailto:x@example\.org\)/);
  assert.match(r.markdown, /\[h\]\(\/rel\/path\)/);
  const { htmlToMarkdown } = await import('../src/convert/html.mjs');
  const based = await htmlToMarkdown(html, { baseUrl: 'https://base.example/dir/' });
  assert.ok(!/javascript|script:|data:|vbscript|file:/i.test(based.markdown), based.markdown);
  assert.match(based.markdown, /\[h\]\(https:\/\/base\.example\/rel\/path\)/);
});

test('docx: a javascript: or data: hyperlink is removed and its text kept', async () => {
  const docx = makeDocx({ extras: false, links: [{ text: 'run me', href: 'javascript:alert(1)' }, { text: 'inline', href: 'data:text/html;base64,PHNjcmlwdD4=' }, { text: 'docs', href: 'https://example.com/docs' }] });
  const r = await one('links.docx', docx);
  assert.ok(!/javascript|data:/i.test(r.markdown), r.markdown);
  assert.match(r.markdown, /run me/);
  assert.match(r.markdown, /\[docs\]\(https:\/\/example\.com\/docs\)/);
});

test('the uuid and unzipper overrides still work with exceljs: a generated id is written and read back, and unzipper opens an xlsx', async () => {
  const bars = await makeXlsxWithDataBar();
  const r = await one('bars.xlsx', bars);
  assert.equal(r.status, 'converted');
  assert.match(r.markdown, /\| 5 \|/);
  const dir = await unzipper.Open.buffer(bars);
  const sheet = dir.files.find((f) => f.path === 'xl/worksheets/sheet1.xml');
  assert.match((await sheet.buffer()).toString('utf8'), /<x14:id>\{[0-9A-F-]{36}\}<\/x14:id>/, 'exceljs wrote an id made by uuid');
  assert.ok(ExcelJS.Workbook, 'exceljs loads with the pinned unzipper');
});

test('a damaged archive is a failure with a reason', async () => {
  const r = await one('broken.zip', Buffer.from('PK\u0003\u0004 definitely not a zip'));
  assert.equal(r.status, 'not-read');
  assert.equal(r.failed, true);
  assert.match(r.why, /could not be opened/);
});

test('files aik cannot read say what to do, per kind (nothing is skipped silently)', async () => {
  const cases = {
    'deck.pptx': /slide decks are not read.*PDF/,
    'old.doc': /old-format Office file.*docx/,
    'photo.jpg': /does not read text inside images/,
    'call.mp4': /transcript/,
    'data.csv': /spreadsheet program/,
    'thing.xyz': /not supported/,
  };
  for (const [name, why] of Object.entries(cases)) {
    const r = await one(name, Buffer.from('x'));
    assert.equal(r.status, 'not-read', name);
    assert.match(r.why, why, name);
  }
});

test('plain .md, .txt and .vtt pass through byte for byte', async () => {
  for (const name of ['a.md', 'b.txt', 'c.vtt']) {
    const bytes = Buffer.from(`# ${name}\n`);
    const r = await one(name, bytes);
    assert.equal(r.status, 'passthrough');
    assert.ok(r.bytes.equals(bytes));
  }
});

test('a missing library is reported as such, with the command that fixes it', async () => {
  await assert.rejects(() => need('aik-library-that-is-not-installed'), (e) => e instanceof DepsMissing && /aik update/.test(e.message) && /npm ci --omit=dev/.test(e.message));
});
