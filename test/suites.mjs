/**
 * Release gate (`npm test`) vs full suite (`npm run test:full`).
 * Gate: critical paths only, wall budget enforced by run-suite.mjs (default 180s).
 * Full: per-file wall budget (default 20s) unless allowlisted in test/slow-allowlist.json.
 */
export const GATE_FILES = [
  'test/add-starter.test.mjs',
  'test/cli.test.mjs',
  'test/global-skills.test.mjs',
  'test/grounding.test.mjs',
  'test/grounding-unit.test.mjs',
  'test/install-shell.test.mjs',
  'test/install-guards.test.mjs',
  'test/install-lifecycle.test.mjs',
  'test/install-record.test.mjs',
  'test/lint.test.mjs',
  'test/lock-after-confirm.test.mjs',
  'test/live-check.test.mjs',
  'test/mermaid.test.mjs',
  'test/pr-since-lock.test.mjs',
  'test/migration-0002.test.mjs',
  'test/onboard-progress.test.mjs',
  'test/personal-data.test.mjs',
  'test/readme.test.mjs',
  'test/repo-ingest.test.mjs',
  'test/resolve.test.mjs',
  'test/workspace-name.test.mjs',
  'test/site.test.mjs',
  'test/skill-layout.test.mjs',
  'test/skills.test.mjs',
  'test/sources.test.mjs',
  'test/update.test.mjs',
  'test/workflows.test.mjs',
  'test/yaml-lite.test.mjs',
  'test/v4-uplift.test.mjs',
];

export const FULL_ONLY_FILES = [
  'test/adapters-consent.test.mjs',
  'test/adapters-lint.test.mjs',
  'test/adapters.test.mjs',
  'test/explore-agenda.test.mjs',
  'test/explore-core.test.mjs',
  'test/explore-roles.test.mjs',
  'test/explore-status.test.mjs',
  'test/explore.test.mjs',
  'test/ingest-stale.test.mjs',
  'test/own.test.mjs',
  'test/pathsetup.test.mjs',
  'test/publish.test.mjs',
  'test/stamp-signing.test.mjs',
  'test/readme-refresh.test.mjs',
  'test/render.test.mjs',
  'test/run.test.mjs',
  'test/upgrade-placeholders.test.mjs',
  'test/verify-flow.test.mjs',
  'test/work.test.mjs',
  'test/corpus-index.test.mjs',
  'test/learn-check.test.mjs',
  'test/learn-facts-edges.test.mjs',
  'test/learn-scope.test.mjs',
];

export const FULL_FILES = [...GATE_FILES, ...FULL_ONLY_FILES];