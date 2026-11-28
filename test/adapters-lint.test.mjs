// `aik lint` refuses secret-looking values in the adapters block and in .cursor/mcp.json, and a skill path the upgrade would overwrite.
// Also: the engine stays free of any other toolkit.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { aik, tmp, write, readFile, ROOT, initWorkspaceCopy } from './helpers.mjs';
import { aikVerb } from './helpers-verb.mjs';
import { walk } from '../engine/scripts/lib/fs-safe.mjs';
import { secretReason, findSecrets, adapterFindings } from '../engine/scripts/lib/adapters.mjs';
import { loadConfig } from '../engine/scripts/lib/workspace.mjs';
import { CONNECTORS } from '../engine/scripts/lib/connectors.mjs';

function initWs(name = 'team-x') {
  const dir = path.join(tmp(), name);
  assert.equal(initWorkspaceCopy(name, dir).status, 0);
  return dir;
}
const lint = (ws) => aikVerb('lint', [], { cwd: ws });
const codes = (r) => [...r.stdout.matchAll(/\[([a-z-]+)\]/g)].map((m) => m[1]);
const addBlock = (ws, text) => fs.appendFileSync(path.join(ws, 'aik.config.yaml'), `\nadapters:\n${text}`);
const GH = 'ghp_abcdefghijklmnopqrstuvwxyz0123456789ABCD';

test('a clean adapters block and an MCP file made of ${env:...} references pass lint', () => {
  const ws = initWs();
  write(path.join(ws, 'adapters', 'c', 'SKILL.md'), '---\nname: c\nprovides: [docs.fetch]\n---\n');
  addBlock(ws, '  confluence: { kind: skill, name: c, path: adapters/c, approved_by: "Ada Example" }\n  onedrive: { kind: mcp, server: ms-365 }\n');
  write(path.join(ws, '.cursor', 'mcp.json'), JSON.stringify({ mcpServers: { x: { command: 'docker', args: ['run', '-e', 'GITHUB_PERSONAL_ACCESS_TOKEN', 'ghcr.io/github/github-mcp-server:v2.1.0'], env: { GITHUB_PERSONAL_ACCESS_TOKEN: '${env:GITHUB_PERSONAL_ACCESS_TOKEN}', Authorization: '${input:token}' } }, y: { url: 'https://mcp.atlassian.com/v2/mcp' } } }, null, 2));
  const r = lint(ws);
  assert.equal(r.status, 0, r.stdout);
  assert.deepEqual(codes(r).filter((c) => /secret|adapter|mcp/.test(c)), []);
});

test('lint rejects a secret-looking value in the adapters block, whatever it is stored under', () => {
  for (const [block, why] of [
    [`  confluence: { kind: mcp, server: ${GH} }\n`, /GitHub token/],
    ['  rally: { kind: cli, command: AKIAABCDEFGHIJKLMNOP }\n', /AWS access key id/],
    ['  rally: { use: own }  # token xoxb-1234567890-abcdefghij\n', /Slack token/],
    ['  onedrive: { kind: mcp, server: abcdefghijklmnopqrstuvwxyz0123456789abcdefghij }\n', /long opaque string/],
    ['  confluence: { use: own, approved_by: "Bearer abcdef1234567890" }\n', /authorization header value/],
  ]) {
    const ws = initWs();
    addBlock(ws, block);
    const r = lint(ws);
    assert.equal(r.status, 1, block);
    assert.ok(codes(r).includes('adapter-secret'), `${block}\n${r.stdout}`);
    assert.match(r.stdout, why, block);
    assert.match(r.stdout, /aik\.config\.yaml:\d+ error \[adapter-secret\]/);
    assert.doesNotMatch(r.stdout, new RegExp(GH), 'the secret itself is not echoed');
  }
});

test('lint rejects secret-looking values in .cursor/mcp.json: token shapes, literal secrets under secret-named keys, credentials in URLs and arguments', () => {
  for (const [json, why] of [
    [{ mcpServers: { a: { command: 'x', env: { GITHUB_PERSONAL_ACCESS_TOKEN: GH } } } }, /GitHub token/],
    [{ mcpServers: { a: { command: 'x', env: { CONFLUENCE_API_TOKEN: 'hunter2hunter2' } } } }, /literal value for "CONFLUENCE_API_TOKEN"/],
    [{ mcpServers: { a: { url: 'https://x.example/mcp', headers: { Authorization: 'Basic dXNlcjpwYXNz' } } } }, /authorization header value/],
    [{ mcpServers: { a: { url: 'https://user:pw@x.example/mcp' } } }, /URL with embedded credentials/],
    [{ mcpServers: { a: { url: 'https://x.example/mcp?api_key=abc123' } } }, /credential in a URL query/],
    [{ mcpServers: { a: { command: 'x', args: ['--api-key=abc123'] } } }, /credential passed as a command-line argument/],
    [{ mcpServers: { a: { command: 'x', env: { PASSWORD: 'p' } } } }, /literal value for "PASSWORD"/],
  ]) {
    const ws = initWs();
    write(path.join(ws, '.cursor', 'mcp.json'), JSON.stringify(json, null, 2));
    const r = lint(ws);
    assert.equal(r.status, 1, JSON.stringify(json));
    assert.ok(codes(r).includes('mcp-secret'), r.stdout);
    assert.match(r.stdout, why, JSON.stringify(json));
    assert.match(r.stdout, /\.cursor\/mcp\.json:\d+ error \[mcp-secret\]/);
  }
  const ws = initWs();
  write(path.join(ws, '.cursor', 'mcp.json'), `{ "mcpServers": { "a": { "command": "x" }, } , "k": "${GH}" `);
  const r = lint(ws);
  assert.ok(codes(r).includes('mcp-secret') && codes(r).includes('mcp-json-invalid'), 'even a file that is not valid JSON is scanned');
  assert.equal(r.status, 1);
});

test('lint reports adapter-override when a required team type has personal setting without break_glass', () => {
  const ws = initWs();
  addBlock(ws, '  confluence: { kind: cli, command: gh, required: true }\n');
  write(path.join(ws, '.aik', 'local.yaml'), 'repo_paths: {}\nadapters:\n  confluence: { kind: cli, command: curl }\n');
  const findings = adapterFindings(ws, loadConfig(ws, { check: false }));
  assert.ok(findings.some((f) => f.code === 'adapter-override'));
  const r = lint(ws);
  assert.equal(r.status, 1);
  assert.ok(codes(r).includes('adapter-override'));
});

test('secretReason: references and ordinary values are not secrets', () => {
  for (const [v, k] of [['${env:CONFLUENCE_API_TOKEN}', 'CONFLUENCE_API_TOKEN'], ['${input:github_token}', 'token'], ['true', 'READ_ONLY_MODE'], ['1', 'GITHUB_READ_ONLY'], ['https://mcp.atlassian.com/v2/mcp', 'url'], ['@softeria/ms-365-mcp-server@0.185.0', ''], ['adapters/confluence-export', 'path'], ['Ada Example', 'approved_by'], ['--api-key=${env:KEY}', '']]) assert.equal(secretReason(v, k), null, `${k}=${v}`);
  assert.ok(secretReason('abc', 'my_secret'));
  assert.deepEqual(findSecrets({ a: { b: ['ok', { c: GH }] } }).map((f) => f.at), ['a.b[1].c']);
  for (const c of CONNECTORS) assert.deepEqual(findSecrets(c.entry()), [], c.id);
});

test('lint rejects a skill whose path the upgrade would overwrite, or that is not a skill, and warns about one that does not provide the capability', () => {
  let ws = initWs();
  addBlock(ws, '  confluence: { kind: skill, name: x, path: scripts }\n');
  let r = lint(ws);
  assert.equal(r.status, 1);
  assert.ok(codes(r).includes('adapter-skill-path'), r.stdout);
  assert.match(r.stdout, /engine-owned/);
  ws = initWs('team-y');
  addBlock(ws, '  confluence: { kind: skill, name: x, path: adapters/x }\n');
  r = lint(ws);
  assert.ok(codes(r).includes('adapter-skill'), r.stdout);
  assert.match(r.stdout, /warning \[adapter-skill\].*does not exist/);
  assert.equal(r.status, 0, 'a missing skill is a warning: a clone without it still lints');
  write(path.join(ws, 'adapters', 'x', 'SKILL.md'), '---\nname: x\nprovides: [tickets.get]\n---\n');
  assert.match(lint(ws).stdout, /does not declare "provides: docs\.fetch"/);
  // a path under .aik is refused by the schema, so the whole config is refused
  ws = initWs('team-z');
  addBlock(ws, '  confluence: { kind: skill, name: x, path: .aik/adapters/x }\n');
  r = lint(ws);
  assert.equal(r.status, 1);
  assert.match(r.stderr, /never under \.aik\//);
});

test('aik lint --help mentions where secrets are looked for', () => {
  assert.match(aik(['lint', '--help'], { cwd: initWs() }).stdout, /adapters block of aik\.config\.yaml and in \.cursor\/mcp\.json/);
});

// ---- the engine depends on no other toolkit --------------------------------------------------------------------------------------

// Written in pieces so that this file does not contain the word it forbids.
const FOREIGN = new RegExp(['dev', 'kit'].join(''), 'i');

test('nothing the engine ships mentions another toolkit (no references to it, and no path that leaves the workspace)', () => {
  const roots = ['engine', 'src', 'bin', 'workspace-template', 'docs', 'global', 'examples', '.github'];
  const files = [...roots.flatMap((r) => walk(path.join(ROOT, r)).map((f) => path.join(r, f))), 'README.md', 'CHANGELOG.md', 'CONTRIBUTING.md', 'NOTICE', 'install.sh', 'package.json'];
  assert.ok(files.length > 100);
  const hits = [];
  for (const f of files) {
    const text = fs.readFileSync(path.join(ROOT, f), 'utf8');
    if (FOREIGN.test(text)) hits.push(f);
  }
  assert.deepEqual(hits, [], 'files that mention another toolkit');
  // what this feature added reaches only into the workspace: no ../ path in its docs, template or scripts
  const mine = ['engine/adapters/README.md', 'engine/scripts/adapters.mjs', 'engine/scripts/lib/adapters.mjs', 'engine/scripts/lib/connectors.mjs', 'workspace-template/aik.config.yaml', 'workspace-template/README.md'];
  for (const f of mine) assert.doesNotMatch(readFile(path.join(ROOT, f)), /(^|[\s"'`(])\.\.\//, `${f} reaches outside the workspace`);
  // and git agrees (a file that is not tracked yet is caught by the walk above)
  const tracked = spawnSync('git', ['grep', '-l', '-i', ['dev', 'kit'].join(''), '--', '.', ':!test'], { cwd: ROOT, encoding: 'utf8' });
  assert.equal(tracked.stdout.trim(), '');
});
