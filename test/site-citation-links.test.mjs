import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import {
  codeCitationUrl, encodeRepoPath, linkifyFootnotes, repoWebBase, resolveRepoLocation,
  validCodeCitationCommit, validCodeCitationLines,
} from '../engine/scripts/lib/site-citation-links.mjs';
import { tmp, write } from './helpers.mjs';

const g = (cwd, ...args) => {
  const r = spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.invalid', '-c', 'init.defaultBranch=main', ...args], { cwd, encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  return r.stdout.trim();
};

test('code citations link on GitHub, GitLab nested groups, Bitbucket; paths encode parentheses', () => {
  const gh = 'git@github.com:acme/api.git';
  assert.equal(
    codeCitationUrl(gh, 'abc1234567890', 'src/a b/foo.ts', 10, 20),
    `https://github.com/acme/api/blob/abc1234567890/${encodeRepoPath('src/a b/foo.ts')}#L10-L20`,
  );
  const paren = codeCitationUrl(gh, 'abc1234567890', 'src/app/(group)/page.tsx', 1, 1);
  assert.match(paren, /%28group%29/);
  assert.equal(
    codeCitationUrl('https://gitlab.com/foo/bar/baz.git', 'deadbeef', 'pkg/x.ts', 3, 3),
    'https://gitlab.com/foo/bar/baz/-/blob/deadbeef/pkg/x.ts#L3',
  );
  assert.equal(
    codeCitationUrl(gh, 'abc1234567890', 'src/x.ts', 5, 5),
  `https://github.com/acme/api/blob/abc1234567890/src/x.ts#L5`,
  );
  assert.equal(repoWebBase('https://deploy:secret@github.com/o/r.git'), 'https://github.com/o/r');
  assert.equal(repoWebBase('https://evil-gitlab-looking.example.com/o/r.git'), null);
});

test('commit and line validation refuses bad inputs', () => {
  assert.ok(validCodeCitationCommit('abc1234'));
  assert.ok(!validCodeCitationCommit('not-hex'));
  assert.ok(!validCodeCitationCommit('abc'));
  assert.ok(validCodeCitationLines(1, 3));
  assert.ok(!validCodeCitationLines(0, 2));
  assert.ok(!validCodeCitationLines(5, 4));
  assert.equal(codeCitationUrl('git@github.com:a/b.git', 'ZZZZZZZ', 'f.ts', 1, 1), null);
});

test('resolveRepoLocation uses clone origin for local manifest paths', () => {
  const clone = tmp('clone-');
  g(clone.replace(/\/[^/]+$/, ''), 'init', '-q', clone);
  g(clone, 'commit', '--allow-empty', '-q', '-m', 'x');
  g(clone, 'remote', 'add', 'origin', 'git@github.com:acme/from-clone.git');
  const src = { id: 'api', type: 'repo', location: clone };
  const resolved = resolveRepoLocation(src, { repo_paths: { api: clone } });
  assert.equal(resolved, 'git@github.com:acme/from-clone.git');
  const url = codeCitationUrl(resolved, 'abc1234', 'src/x.ts', 1, 2);
  assert.match(url, /github\.com\/acme\/from-clone\/blob\/abc1234/);
  assert.equal(resolveRepoLocation({ id: 'x', type: 'repo', location: '/missing/path' }, { repo_paths: {} }), null);
  assert.equal(resolveRepoLocation({ id: 'x', type: 'repo', location: '/missing/path' }, { repo_paths: { x: '/missing/path' } }), null);
});

test('footnote linkify: opt-out, credentials, document source_url, bracket escaping', () => {
  const manifest = {
    sources: [
      { id: 'api', type: 'repo', location: 'https://github.com/acme/api.git' },
      { id: 'design', type: 'markdown', location: 'design.md', source_url: 'https://example.com/design' },
      { id: 'local', type: 'repo', location: '/var/ws/clone' },
    ],
  };
  const body = [
    '[^1]: [api@abc1234] src/main.ts:1-2 "quote"',
    '[^2]: [design] L4-6 "bit"',
    '[^3]: [local@fff0000] x.ts:1-1 "n"',
  ].join('\n');
  const on = linkifyFootnotes(body, manifest, { enabled: true });
  assert.match(on, /\[\^1\]: \[api@abc1234\] \[src\/main\.ts:1-2\]\(https:\/\/github\.com\/acme\/api\/blob\/abc1234/);
  assert.match(on, /\[\^2\]: \[design\] \[L4-6\]\(https:\/\/example\.com\/design\)/);
  assert.match(on, /^\[\^3\]: \[local@fff0000\] x\.ts:1-1 "n"$/m);
  assert.equal(linkifyFootnotes(body, manifest, { enabled: false }), body);
  const badCred = linkifyFootnotes('[^1]: [api@abc1234] src/x.ts:1-1 ""', {
    sources: [{ id: 'api', type: 'repo', location: 'https://user:secret@github.com/acme/api.git' }],
  }, { enabled: true });
  assert.match(badCred, /github\.com\/acme\/api\//);
  assert.doesNotMatch(badCred, /secret/);
});

test('footnote linkify keeps locator text verbatim (path:5-5) and quote bytes', () => {
  const manifest = {
    sources: [{ id: 'api-gateway', type: 'repo', location: 'https://github.com/auro-org/api-gateway.git' }],
  };
  const input =
    '[^1]: [api-gateway@01117ba] src/main/resources/application.yml:5-5 "    import: ${SPRING_CONFIG_IMPORT:http://config-server:8888}"';
  const out = linkifyFootnotes(input, manifest, { enabled: true });
  assert.match(
    out,
    /\[\^1\]: \[api-gateway@01117ba\] \[src\/main\/resources\/application\.yml:5-5\]\(https:\/\/github\.com\/auro-org\/api-gateway\/blob\/01117ba\/src\/main\/resources\/application\.yml#L5\) "    import: \$\{SPRING_CONFIG_IMPORT:http:\/\/config-server:8888\}"/,
  );
  assert.doesNotMatch(out, /application\.yml#L5\) -5/);
  const paren = linkifyFootnotes(
    '[^2]: [api-gateway@01117ba] src/app/(routes)/page.tsx:1-1 "has [brackets] and (parens)"',
    manifest,
    { enabled: true },
  );
  assert.match(paren, /\[src\/app\/\(routes\)\/page\.tsx:1-1\]\(https:\/\/github\.com\/auro-org\/api-gateway\/blob\/01117ba\/src\/app\/%28routes%29\/page\.tsx#L1\)/);
  assert.match(paren, /"has \[brackets\] and \(parens\)"/);
});