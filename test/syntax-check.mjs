#!/usr/bin/env node
/**
 * Syntax check: parses every tracked .mjs and .js file with `node --check`, without running it.
 * It catches syntax errors only, not style or type mistakes. Exit 1 lists each file that does not parse.
 *
 * Usage: npm run check
 */
import { execFileSync, spawn } from 'node:child_process';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const files = execFileSync('git', ['ls-files', '-z', '--', '*.mjs', '*.js'], { cwd: ROOT, encoding: 'utf8' })
  .split('\0')
  .filter(Boolean);

function check(file) {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, ['--check', `./${file}`], { cwd: ROOT });
    let stderr = '';
    child.stderr.on('data', (chunk) => { stderr += chunk; });
    child.on('error', (error) => resolve({ file, message: error.message }));
    child.on('close', (code) => resolve(code === 0 ? null : { file, message: stderr.trim() }));
  });
}

const failed = [];
const queue = [...files];
const workers = Array.from({ length: Math.max(1, os.availableParallelism?.() ?? os.cpus().length) }, async () => {
  while (queue.length) {
    const result = await check(queue.shift());
    if (result) failed.push(result);
  }
});
await Promise.all(workers);
failed.sort((a, b) => a.file.localeCompare(b.file));

if (failed.length) {
  for (const { file, message } of failed) console.error(`${file}\n${message}\n`);
  console.error(`syntax check: ${failed.length} of ${files.length} file(s) do not parse`);
  process.exit(1);
}
console.log(`syntax check: ${files.length} file(s) parse`);
