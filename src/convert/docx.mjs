// Word (.docx) -> Markdown with mammoth, then the shared HTML converter, so headings, lists, links and tables (as Markdown tables) survive.
// What mammoth cannot carry is counted from the package itself and reported: pictures, comments, header/footer text, embedded objects.
import { need, plural, frame } from './util.mjs';
import { htmlToMarkdown } from './html.mjs';

const TEXT = /<w:t[ >]/;

/** Count what the .docx holds that the text conversion does not carry. */
async function inspectPackage(buffer) {
  const { unzipSync, strFromU8 } = await need('fflate');
  const found = { media: 0, comments: 0, headerFooterText: 0, embeddings: 0, charts: 0 };
  let files;
  try { files = unzipSync(new Uint8Array(buffer), { filter: (f) => /^word\/(media\/|embeddings\/|charts\/|comments\.xml$|header\d*\.xml$|footer\d*\.xml$)/.test(f.name) && f.originalSize < 50 * 1024 * 1024 }); } catch { return found; }
  for (const [name, data] of Object.entries(files)) {
    if (name.startsWith('word/media/')) found.media += 1;
    else if (name.startsWith('word/embeddings/')) found.embeddings += 1;
    else if (name.startsWith('word/charts/') && name.endsWith('.xml') && !name.includes('/_rels/')) found.charts += 1;
    else if (name === 'word/comments.xml') found.comments = (strFromU8(data).match(/<w:comment[ >]/g) ?? []).length;
    else if (TEXT.test(strFromU8(data))) found.headerFooterText += 1;
  }
  return found;
}

export async function convertDocx({ name, buffer }) {
  const mammoth = await need('mammoth');
  const m = mammoth.default ?? mammoth;
  const result = await m.convertToHtml({ buffer }, {
    // pictures are not embedded as data; the converter turns each into "[Image: alt text]" and counts it
    convertImage: m.images.imgElement((image) => Promise.resolve({ src: 'aik-image', alt: image.altText ?? '' })),
  });
  const html = await htmlToMarkdown(result.value, { wholePage: true });
  const gaps = [...html.gaps.filter((g) => !/^\d+ images? not read/.test(g))];
  const pkg = await inspectPackage(buffer);
  if (pkg.media) gaps.unshift(`${plural(pkg.media, 'picture')} not read (text inside pictures is not extracted; the alt text is kept where there is one)`);
  if (pkg.charts) gaps.push(`${plural(pkg.charts, 'chart')} not read (the numbers behind a chart are not in the text)`);
  if (pkg.embeddings) gaps.push(`${plural(pkg.embeddings, 'embedded object')} not read (for example a spreadsheet pasted into the document)`);
  if (pkg.comments) gaps.push(`${plural(pkg.comments, 'comment')} not read`);
  if (pkg.headerFooterText) gaps.push(`text in headers or footers (${plural(pkg.headerFooterText, 'part')}) not read`);
  for (const msg of result.messages.filter((x) => x.type === 'error')) gaps.push(`the converter reported: ${msg.message}`);
  const notes = [...html.notes];
  if (!html.markdown.trim()) {
    return { name, format: 'docx', status: 'not-read', why: 'the document has no text that could be read', meta: {}, gaps, notes };
  }
  return {
    name, format: 'docx', status: 'converted', meta: { label: 'Word document' }, gaps, notes,
    markdown: frame({ name, label: 'Word document', title: null, body: html.markdown, gaps }),
  };
}
