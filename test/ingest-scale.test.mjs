// A large mixed ingest does not break the older `aik ingest folder`: staged copies live in .aik/added, not in the folder it reads by default.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { tmp, write, aik } from './helpers.mjs';
import { loadManifest } from '../engine/scripts/lib/workspace.mjs';
import { makeDocx, makeXlsx } from './convert-fixtures.mjs';

test('300 files in one mixed ingest, then plain `aik ingest folder` with no argument: both exit 0, and the folder command still sees only its own folder', async () => {
  const env = { AIK_HOME: tmp('aikhome-') };
  const ws = path.join(tmp(), 'scale-ws');
  assert.equal(aik(['init', 'scale-ws', ws, '--no-git'], { env }).status, 0);
  const d = tmp('scale-');
  for (let i = 0; i < 280; i++) write(path.join(d, 'docs', `note-${i}.md`), `# Note ${i}\n\nBody of note ${i}: the nightly job number ${i} starts at 02:00.\n`);
  for (let i = 0; i < 12; i++) fs.writeFileSync(path.join(d, 'docs', `spec-${i}.docx`), makeDocx({ extras: false }));
  for (let i = 0; i < 8; i++) fs.writeFileSync(path.join(d, 'docs', `sheet-${i}.xlsx`), await makeXlsx());
  const mixed = aik(['ingest', path.join(d, 'docs'), '--no-index'], { cwd: ws, env });
  assert.equal(mixed.status, 0, mixed.stdout.slice(-600) + mixed.stderr);
  assert.match(mixed.stdout, /\(300 files: \d+ added/);
  const staged = fs.readdirSync(path.join(ws, '.aik', 'added'), { recursive: true }).filter((f) => f.endsWith('.md'));
  assert.ok(staged.length >= 200, `${staged.length} staged files, more than the 200 the older command takes in one go`);
  const before = loadManifest(ws).sources.length;
  assert.ok(before >= 200);

  const plain = aik(['ingest', 'folder', '--no-index'], { cwd: ws, env });
  assert.equal(plain.status, 0, plain.stdout.slice(-600) + plain.stderr);
  assert.match(plain.stdout, /0 added, 0 updated, 0 unchanged, 0 skipped\./);
  assert.equal(loadManifest(ws).sources.length, before);

  write(path.join(ws, 'sources', 'exports', 'extra.md'), '# Extra\n\nA file placed by hand in the folder the older command reads.\n');
  const withFile = aik(['ingest', 'folder', '--no-index'], { cwd: ws, env });
  assert.equal(withFile.status, 0, withFile.stderr);
  assert.match(withFile.stdout, /1 added, 0 updated, 0 unchanged, 0 skipped\./);

  const again = aik(['ingest', path.join(d, 'docs'), '--no-index'], { cwd: ws, env });
  assert.equal(again.status, 0);
  assert.match(again.stdout, /0 added, 0 updated, 300 unchanged/);
});
