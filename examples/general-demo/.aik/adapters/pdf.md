# Adapter: pdf

**Status:** implemented. **How:** script, `scripts/adapters/pdf.mjs`. **Relies on:** `pdftotext` from poppler (macOS: `brew install poppler`; Debian/Ubuntu: `apt install poppler-utils`). The script reports clearly when it is missing; nothing else is needed.

```bash
node scripts/ingest.mjs pdf sources/exports/requirements-spec.pdf --id requirements-spec
```

Extracts the PDF's text layer with `pdftotext -layout` and writes it to `sources/normalized/<id>.md`, with `<!-- page N -->` markers so claims can cite pages.

Limits you should know about:

- **No OCR.** A scanned PDF (images of text) yields little or nothing; the adapter says so. Run OCR elsewhere and ingest the result as Markdown.
- Tables and multi-column layouts come out as plain text and may be jumbled. Spot-check anything you rely on.
- Diagrams and images are dropped.
- The input must start with the `%PDF-` header; maximum 100 MB.

Trust tier defaults to `human-docs`; use `--ai-generated` for machine-written documents.
