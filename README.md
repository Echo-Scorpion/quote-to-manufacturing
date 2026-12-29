# Quote to Manufacturing

[![Verify handoff on main](https://github.com/Echo-Scorpion/quote-to-manufacturing/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/Echo-Scorpion/quote-to-manufacturing/actions/workflows/ci.yml)

**The price is right. The right rail is wrong.** Quote `Q-08` specifies a left and a right rail. Both cost 1,500 minor units. A build with two left rails preserves the total and changes the product.

This offline JavaScript library helps sales engineers and production planners compare a proposed build with the **accepted revision**. It can also trace selected options to material demand and reconcile recorded production stages with inspections. Use the CLI for one file, the ES module in an application, or the standalone review page for a walkthrough.

## Try the rail swap

Use **Node.js 24 or later**. The CLI and library have no runtime dependencies. Clone this repository or unpack its source archive and work from its root.

```sh
git clone https://github.com/Echo-Scorpion/quote-to-manufacturing.git
cd quote-to-manufacturing
node cli.mjs examples/02-same-price-swap
```

The CLI writes one line to stdout.

```json
{"status":"review","quote":"Q-08","accepted_positions":["01"],"issues":[{"position":"01","slot":"right","code":"part_changed"}]}
```

Exit code `0` means there is a report. Check its status. The [accepted right rail](examples/02-same-price-swap/input.json) is `RAIL-B`. The build supplies `RAIL-A`. Compare with [one order across two documents](examples/01-one-order-two-documents/input.json), where the same position matches exactly once.

## See both sides

Open the local copy of [review.html](review.html) in a modern browser. No server or Node installation is needed for this page. Select **Same-price swap**, then switch between **Dealer** and **Production planner**. The finding stays the same. The dealer can confirm the selection and the planner can restore the part or refer the change for review.

![Offline review of Q-08 revision 03. Position 01 has RAIL-B accepted and RAIL-A proposed on the right. Hardware and the left rail match. Position 02 is deferred.](docs/same-price-swap.png)

**Open JSON** reads a local file. **Save report** downloads a report that can contain source evidence. Keep actual order data and reports private. Every bundled input, expected decision and screenshot uses fictional data created for this project.

## Call the library

Run this as an ES module at the project root. Parsing the original text first catches duplicate keys and unsafe numbers.

```js
import { readFile } from 'node:fs/promises';
import { compare, explain, parsePacket } from './index.mjs';

const packet = parsePacket(await readFile('examples/02-same-price-swap/input.json', 'utf8'));
const comparison = compare(packet);
for (const finding of explain(packet, comparison).findings) {
  console.log(finding.planner);
}
```

The example prints `Restore the accepted part or refer the substitution for review.` Use `node cli.mjs --explain examples/02-same-price-swap` for the full evidence.

For another application, run `npm pack --offline --ignore-scripts` in the source directory. Copy the resulting archive into the consuming project and run `npm install --offline --ignore-scripts --no-audit --no-fund ./quote-to-manufacturing-0.2.0.tgz`. Import from `quote-to-manufacturing` or use the installed `quote-check` command in an npm script. Registry publishing is disabled.

## Choose the right check

| Run from the project root | What to look for |
| --- | --- |
| `node cli.mjs --export samples/cabinet` | A [62 cm door](samples/cabinet/input.json) matches [620 mm and oak](samples/cabinet/decision.json). Checking part numbers alone would miss a wrong width. |
| `node cli.mjs --trace samples/rail-plan` | [Two rails and a brake](samples/rail-plan/input.json) produce [three links](samples/rail-plan/decision.json). The rails contribute two and six clips to one line. |
| `node cli.mjs --replay samples/history` | [Fifteen events](samples/history/input.json) include a [rejected late approval and two completed stages](samples/history/decision.json). |
| `node cli.mjs --replay samples/cabinet-service` | [Two hinge copies](samples/cabinet-service/input.json) retain the [recorded deviation from H-01 to H-02](samples/cabinet-service/decision.json). |

Read the [comparison rules](SPEC.md), [API, error codes and schemas](docs/contract.md), [history and service guide](docs/history.md) and [troubleshooting guide](docs/troubleshooting.md). The [JavaScript](callers/planner.mjs) and [Python](callers/reconcile.py) callers check the same history independently.

## Reference cases

Each input has an independently specified JSON decision. Run the CLI with the directory containing the selected `input.json`.

| Input | Expected result |
| --- | --- |
| [One order, two documents](examples/01-one-order-two-documents/input.json) | [One accepted position matches](expected/01-one-order-two-documents.json) |
| [Same-price swap](examples/02-same-price-swap/input.json) | [Right rail changed](expected/02-same-price-swap.json) |
| [Unaccepted option](examples/03-option-not-accepted/input.json) | [Only offered](expected/03-option-not-accepted.json) |
| [Old revision](examples/04-old-revision/input.json) | [Revision mismatch](expected/04-old-revision.json) |
| [Duplicate position](examples/05-duplicate-position/input.json) | [Duplicate build](expected/05-duplicate-position.json) |
| [Deferred build](examples/06-deferred-build/input.json) | [Missing and deferred builds](expected/06-deferred-build.json) |
| [Multiple differences](examples/07-multiple-differences/input.json) | [Quantity, missing slot and extra slot](expected/07-multiple-differences.json) |
| [Two accepted positions](examples/08-two-accepted-positions/input.json) | [Two positions match](expected/08-two-accepted-positions.json) |

## Maturity and limits

This is an experimental, advisory library. Source version `0.2.0` uses rules `quote-build/1.1` and [version 2 reports](schemas/report-v2.schema.json). Retain the producing version with [earlier records](docs/history.md#reviewing-earlier-records).

- Only an accepted revision sets the baseline. An offer, a price or another document cannot authorize equipment. A wholly deferred quote without builds can match.
- The library expects structured JSON. It cannot interpret PDFs, recover omitted selections, expand a live bill of materials, authenticate a signer or certify a physical build.
- The owning application handles order creation, pricing, eligibility, approvals, inventory and release. A report never authorizes a transaction.
- Production adoption, real-order accuracy, reviewer time savings and the time for a new engineer to add a product family remain unverified.

## Verify and contribute

Run `npm test` for the serial Node tests. With Python 3.13 or 3.14, `python verify.py --run node cli.mjs` also checks the eight CLI decisions and preservation of the inputs. See [Contributing](CONTRIBUTING.md) for the full build and installed-package checks, [community expectations](CODE_OF_CONDUCT.md) and [private security reporting](SECURITY.md).

[Apache License 2.0](LICENSE) · [Notice](NOTICE) · [Provenance and third-party tools](THIRD_PARTY.md)
