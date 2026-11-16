# Contributing

Thanks for your interest. This project is maintained by Cam Chau ([@chauthehienp3c1](https://github.com/chauthehienp3c1)).

## Licence and CLA

The project is licensed under the [Apache License 2.0](LICENSE). Contributions are made under the [Contributor Licence Agreement](CLA.md): you keep your copyright and grant the maintainer a perpetual, irrevocable licence to use, sublicense and relicense your contribution under any terms.

**You must sign the [CLA](CLA.md) before your first pull request can be merged.** The [CLA Assistant](https://cla-assistant.io) bot comments on your pull request with a link; sign in with GitHub and click "I agree". It records your agreement once, and the required `license/cla` check then passes on all your future pull requests. The CLA is a plain-language draft and has not been reviewed by a lawyer.

## How to contribute

1. Open an issue first for anything larger than a small fix.
2. Keep pull requests small and focused.
3. Make sure the checks in CI pass before asking for review.

## Test time budgets

`npm run test:full` enforces a **180s** wall-clock budget for the whole suite and a **60s** budget per test file. A file that needs longer must be listed in `test/slow-allowlist.json` with `file`, `max_seconds`, `reason`, and `approved_by`. **Adding or raising an allowlist entry requires explicit approval from the repo owner (Cam Chau) in the PR** — CODEOWNERS routes that file to the owner.

## Signed commits

Commits to `main` must be signed (GitHub shows them as "Verified"). See [GitHub: signing commits](https://docs.github.com/en/authentication/managing-commit-signature-verification/signing-commits).
