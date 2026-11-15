# What is and is not built

Working draft, engine v0.6.0. Nobody can promise a language model never invents anything; what is and is not checked is in [grounding.md](https://github.com/chauthehienp3c1/team-atlas/blob/main/docs/grounding.md).

## Built and tested

Run by `npm test` (and in CI on Linux and macOS) and by hand:

- Workspaces: `atlas init|upgrade|doctor|list|add|self-update`; the workspace verbs (`atlas status|ingest|sync|stale|lint|index|banners|cite|findings|work|review|publish|run`: the workspace's own script runs, from any subfolder, with arguments, stdin and exit status intact, awkward arguments checked for shell safety, and the three commands that need a person at a terminal refusing without one); `atlas status` on an empty workspace and on the demo; the new role on upgrade; the installer (against a local git repository standing in for GitHub, under a throwaway HOME, and once through the real public URL), README and placeholder refresh on upgrade, schema migrations 1 to 2 and 2 to 3.
- Checks: `lint-kb` (citations, diagrams, secrets, index; each rule with a planted fault), `lint-work`, `check-stale`, `sync-status`, review and verify records, findings, scope check.
- Sources: the repo, markdown, transcript and PDF adapters (PDF with a stand-in `pdftotext`), the pull-request adapter (with a stand-in `gh`), `ingest folder`, `ingest locate`.
- Refresh: `sync-sources`, including `--pull`, against real git clones.
- Publishing: the Markdown bundle; the static site with the default template and with a team's own template, checked for pages present, links and anchors resolving, footnotes and diagrams carried through, review banner present, and raw HTML neutralised (also built from the demo workspace in CI); the Confluence publisher against a **stand-in server**.
- The demo workspace and the three GitHub workflows (their structure).

## Written but not run for real

- **Confluence.** The publisher has never run against a real Confluence. It targets Confluence Cloud's REST API v1 and was only exercised against a stand-in server written from the API's documented shape, so a real server may differ. Data Center and Server are not supported.
- **The GitHub Pages workflow** (`.atlas/publishers/pages-workflow.yml`) has never been run on GitHub. The site it deploys has only been checked structurally, not opened in browsers; diagrams show as source text unless a team sets `mermaid_script`.
- **The skills** are instructions for an agent, so the tests run their scripts rather than the agents. For 0.5.0, two fresh models in turn followed the README on fictional material (install, ingest a mixed folder, onboarding stages 1 and 2, a code change and a refresh, then both publish commands). Both finished. For 0.6.0 two fresh models in turn (the second after the fixes from the first) followed the new README as a solution designer using only `atlas` commands: install from a local stand-in for the release, init, import a repo and a mixed folder, onboarding stages 1 and 2 (read from the skill files, because they could not type slash commands). Both finished; what they tripped on is fixed or listed in the [CHANGELOG](https://github.com/chauthehienp3c1/team-atlas/blob/main/CHANGELOG.md). Neither could start a second agent, so `atlas-verify` has not been run by an agent on these pages. The interactive confirmation of `atlas review` was run by hand through a pseudo-terminal, not in the test suite; the tests only check that it refuses without a terminal. `atlas-ask`, onboarding stages 3 and 4, the global `/atlas` skill and the second-agent check have not been run by an agent.
- The real `pdftotext` path, `lint-kb --mermaid-cli`, and the pull-request adapter against a live repository.

## Not built

- Connectors: Confluence, OneDrive/SharePoint and Rally are "export, then ingest" (see [sources.md](sources.md)). Word, slides, spreadsheets and HTML exports are not read; export them as PDF or Markdown.
- Video and audio: the tool cannot watch or listen; it needs a transcript.
- Unattended publishing (a schedule that publishes). Publishing is a step a person takes.
- Importing back from anything that was published.

## Limits to know about

The linter checks Mermaid *structure* only, so a passing lint does not mean a diagram renders. Frontmatter and config use a small YAML subset (anything outside it is rejected with a line number, never misread). Trust tiers and evidence labels are only as good as the review that follows: nothing here can verify that a claim is true.
