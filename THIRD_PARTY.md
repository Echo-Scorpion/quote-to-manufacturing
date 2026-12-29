# Provenance

The comparison code, rules, examples, test generators, browser interface and inline icon are project materials. All cases are synthetic. They use invented quote, drawing, order, receipt, inspection and serial references. No business exports or human performance records are required to reproduce them.

The [README image](docs/same-price-swap.png) is an existing capture of the project's own [offline viewer](review.html) at 1,360 pixels wide. To reproduce it, open the viewer locally, choose **Same-price swap** and **Production planner**, and leave **Input evidence** closed. The [packet](examples/02-same-price-swap/input.json) and [expected decision](expected/02-same-price-swap.json) record the discrepancy. Fonts come from the viewing system.

The library has no third-party runtime dependencies. The viewer embeds this project's JavaScript, CSS and fictional packets. Its build uses Node.js built-ins. The schemas reference the [JSON Schema Draft 2020-12](https://json-schema.org/draft/2020-12) specification.

## Development tools

These tools are installed separately. Their software and licenses are not bundled in the npm archive.

| Tool | Source and license | Use |
| --- | --- | --- |
| TypeScript | [Microsoft/TypeScript](https://github.com/microsoft/TypeScript), Apache-2.0 | Check the declarations against a consumer |
| Playwright and playwright-core | [Microsoft/Playwright](https://github.com/microsoft/playwright), Apache-2.0 | Run the browser checks using a separate [Chromium](https://www.chromium.org/chromium-projects/) installation with its own notices |
| jsonschema and its dependencies | [jsonschema](https://pypi.org/project/jsonschema/), [attrs](https://pypi.org/project/attrs/), [jsonschema-specifications](https://pypi.org/project/jsonschema-specifications/), [referencing](https://pypi.org/project/referencing/), [rpds-py](https://pypi.org/project/rpds-py/), MIT | Check schema structure and example reports |
| GitHub Actions | [checkout](https://github.com/actions/checkout), [setup-node](https://github.com/actions/setup-node), [setup-python](https://github.com/actions/setup-python), MIT | Prepare the hosted test environment |

See the source repository for the exact npm lockfile, hashed Python requirements and pinned workflow commits. The [license text](LICENSE) is the [Apache Software Foundation's unmodified version 2.0](https://www.apache.org/licenses/LICENSE-2.0.txt). Project attribution is in [NOTICE](NOTICE).
