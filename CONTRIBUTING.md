# Contributing

Start with a small fictional input and its expected decision. For a defect, show the smallest difference between the expected and actual reports. For a new mapping, explain which accepted field it preserves and what should happen when evidence is missing.

Use [issues](https://github.com/Echo-Scorpion/quote-to-manufacturing/issues) for ordinary questions and changes. Follow the [community guidelines](CODE_OF_CONDUCT.md). Report sensitive issues [privately](SECURITY.md). Never include live orders, source exports, personal details or unredacted reports.

## Quick checks

Use Node.js 24 or newer with npm and Python 3.13 or 3.14. Run commands at the source root. These checks need no third-party packages.

```sh
node cli.mjs examples/02-same-price-swap
python verify.py
python verify.py --run node cli.mjs
npm test
```

The first Python command checks file structure. The second runs all eight CLI cases in fresh directories and compares the JSON and original input bytes. `npm test` runs the tests listed in `package.json` with a single worker. Add new test files to the package and its allowlist. For one suite, try `node --test --test-concurrency=1 test/rules.test.mjs`.

## Full verification

Start in a clean checkout with an activated Python virtual environment. On Linux or macOS, create it with `python -m venv .venv` and activate it with `source .venv/bin/activate`. In PowerShell use `.\.venv\Scripts\Activate.ps1`. Installation needs network access. Use the versions in the lockfiles.

```sh
npm ci --ignore-scripts --no-audit --no-fund
python -m pip install --only-binary=:all: --require-hashes -r requirements-dev.txt
node node_modules/playwright/cli.js install --only-shell chromium
node tools/check.mjs --full
```

The [workflow](https://github.com/Echo-Scorpion/quote-to-manufacturing/actions/workflows/ci.yml) runs on public repositories only. It uses Ubuntu 24.04, Node.js 24 and Python 3.14. On a minimal Linux installation, Playwright may also need system libraries. Use its documented [browser dependencies](https://playwright.dev/docs/browsers#install-system-dependencies) or set `CHROMIUM_PATH` to a compatible local executable.

The full check compares generated files with source, runs the Node and CLI suites, validates schemas, checks synthetic decisions and material histories, runs the documented JavaScript examples, type-checks a consumer and exercises the offline viewer at two widths. It also packs and installs a temporary archive offline, compares its exact contents with an independent list, and runs both callers, the installed tests and the CLI fixtures. For just the offline package check, use `python -B tools/check_package.py --full`.

## Change the source

- Read [the contract](SPEC.md) and [the API guide](docs/contract.md). Keep comparison rules separate from file and browser I/O. Test an affected case and a nearby case that must keep working.
- Edit the source modules in `lib/` or `web/`. Rebuild the standalone viewer with `node tools/build-viewer.mjs`. Use `node tools/schema.mjs` for current schemas and declarations. Preserve the historical report schema.
- If a fixture must change, inspect its expected decision separately. Rebuild the two fictional histories with `node tools/make-example.mjs` and `python -B tools/cabinet_case.py` only when their inputs intentionally change. Rebuild the viewer last.
- The repository uses an allowlist in `.gitignore`. Review new paths individually. For files shipped in the npm archive, update both `package.json` and `tools/check_package.py`. Check the staged diff and exclude generated archives, dependencies and private data.

Submit focused pull requests with the behavior change, the checks you ran and any remaining limits. Contribute only material you are entitled to share under the [Apache License 2.0](LICENSE). Preserve applicable notices and document third-party sources.
