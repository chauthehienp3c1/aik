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

- **`npm test` (release gate):** **90s** wall-clock for the whole gate set (`AIK_GATE_WALL_SEC`).
- **`npm run test:full`:** **180s** wall-clock for all test files (`AIK_FULL_WALL_SEC`).
- On failure over budget, `test/run-suite.mjs` prints per-file timings and the ten slowest files.
- **New tests** should stay fast: no network calls, no cloning real remotes—use local bare repos and fixtures in `test/helpers.mjs`. Anything that needs network or a long real clone belongs in the full suite only if unavoidable; longer per-file caps require an owner-approved row in `test/slow-allowlist.json` (**adding or raising entries needs Cam Chau's OK in the PR**).

## Signed commits

Commits to `main` must be signed (GitHub shows them as "Verified"). See [GitHub: signing commits](https://docs.github.com/en/authentication/managing-commit-signature-verification/signing-commits).
