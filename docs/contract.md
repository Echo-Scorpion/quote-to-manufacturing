# Comparison contract

Use the smallest entry point that can see all customer-significant information. The original [position and slot rules](../SPEC.md) describe the basic interface. Applications with dimensions or other selected characteristics should supply a family profile to `reviewExport` or `trace`. Passing only the stripped quote and parts to `compare` discards that evidence.

## Files and API

Each CLI operation reads only `input.json` in the named directory. The file must be a regular UTF-8 file no larger than 16 MiB. Use whole integer literals for numbers. Preserve identifiers and decimal measurements as strings. An optional UTF-8 BOM is accepted. The parser rejects duplicate object members, unsafe or fractional numeric tokens, syntax errors and nesting beyond 96 levels. The API accepts plain JSON data. Call `parsePacket(raw)` before other operations to detect duplicates and rounding in the original text. A prior generic JSON parse can already have lost that information.

| Command after `node cli.mjs` | Function | Returns |
| --- | --- | --- |
| `DIRECTORY` or `--compare DIRECTORY` | `compare(packet)` | Ordered comparison |
| `--explain DIRECTORY` | `explain(packet, optionalComparison)` | Current values, sales evidence and guidance |
| `--export DIRECTORY` | `reviewExport({source, builds, profile})` | Full configuration, findings, gaps and coverage |
| `--trace DIRECTORY` | `await trace({snapshot, plan})` | Reconciled material contributions and content IDs |
| `--replay DIRECTORY` | `await replay({format, events})` | Complete ordered history |

Library-only functions include `adaptQuote(source)`, `snapshotFor(acceptance, candidate)`, `await fingerprint(value)` and `await serviceRecord(history, {plant, serial})`. The [ESM declarations](../index.d.mts) describe arguments and results. A `PacketError` carries a path and explanation for malformed evidence. A well-formed business discrepancy returns a report. The API performs no I/O. Its comparison functions leave inputs intact.

## What is comparable

An authoritative source identifies the accepted revision. An offer, proposal or discount establishes no new acceptance. Compare text exactly using JavaScript's UTF-16 code-unit order. Preserve case, whitespace and leading zeros. Reject blank identifiers. Require positive safe whole quantities. Preserve a repeated part in different slots, and reject duplicate slots within any one list and duplicate quote positions. Included and offered lists are separate. An included slot takes precedence.

The first applicable position condition wins. Its slot is null and comparison inside that position stops. A deferred position with no build produces no finding. Process the remaining positions independently.

| Priority | Code | Condition |
| --- | --- | --- |
| 1 | `duplicate_build` | Multiple proposed builds reference this position |
| 2 | `unknown_position` | The build refers to a position outside this quote |
| 3 | `deferred_position` | A deferred position has been scheduled |
| 4 | `missing_build` | No build covers an accepted position |
| 5 | `quote_mismatch` | The linked quote ID differs |
| 6 | `revision_mismatch` | The quote ID agrees and the revision differs |

For comparable positions, compare each included or installed slot once. Offers that remain absent cause no work.

| Code | Condition |
| --- | --- |
| `offered_only` | An unaccepted item exactly equals an offer by slot, part and quantity |
| `extra_slot` | An unaccepted item differs from the offer or has no offer |
| `missing_slot` | An included slot is absent |
| `part_changed` | Part differs, even if quantity also differs |
| `quantity_changed` | Part agrees but quantity differs |

A basic `match` means all comparable slots agree and there are no position issues. This includes a wholly deferred quote without builds. Keep that separate from evidence that production work exists. For a `review`, `explain` supplies the role, both values and source documents. When given a cached comparison it rejects any disagreement with a fresh comparison. A comparison alone cannot authenticate the earlier input. Use content IDs to establish exact package identity.

Reference prices are optional integer minor units. The explanation may state that listed reference prices coincide. The comparison makes no pricing decisions. In the [same-price example](../examples/02-same-price-swap/input.json) the dealer checks the original selection and the planner restores the rail or refers the proposed substitution for an external decision.

## Translate a source

[Quote lines](../samples/rail-plan/input.json) group sales lines under explicitly accepted or deferred positions. Each line has a distinct ID and references a listed document. `included` enters the accepted configuration for an accepted position. `offered` stays separate. A `discount` line carries integer minor units and is recorded in `excluded` with its source. Never infer equipment from discounts, totals or document counts.

For a legitimate split, give every contributing line the same explicit `group` and identical position, kind, slot, part and attributes. Quantities sum exactly. A group may refer to only one target. Two descriptions of the same whole line should be represented as supporting documents, never as additive rows. Unknown documents, repeated document references in an export, repeated line IDs, inconsistent groups and overflow fail closed.

[Dealer book](../samples/cabinet/input.json) maps `number` and `version` to the quote identity, `key` to position, `won` to its decision, `bay` to slot, `sku` to part, `units` to count and `chosen` to inclusion. Both Boolean decisions are required. `measurements` carries the selected attributes. An omitted or unknown field cannot be silently assumed.

## Add a family

1. Identify an independent owner for the required customer fields. Version the profile whenever the mapping or interpretation changes. Define an explicit entry for each accepted slot, including a `fields: []` entry for a part-only slot.
2. Map source and build records without consulting the opposite side. Preserve unmapped fields for review. Use text for discrete attributes such as finish and handedness. Use a decimal string and a declared unit for measurements.
3. Give every measurement a canonical unit and a positive factor for each supported unit. The canonical unit must have factor `"1"`. Factors multiply to the base unit exactly. Decimal inputs allow up to 40 integral and 24 fractional digits. There is no floating-point rounding, implicit alias or tolerance.
4. Exercise a valid conversion, a close mismatch, an unsupported unit and a required field omitted on both sides. Require matching engineering attributes and as-built measurements before treating the entire chain as verified.

Set `required: true` on a slot definition only when every accepted position in that family must include the slot. This independent requirement detects an omission shared by both exports. Optional equipment such as the unselected brake should use the default conditional check.

The cabinet definition compares `62 cm` with `620 mm` and checks the finish. A proposed `600 mm` panel still matches at the part level. The full report returns `characteristic_changed` and the two measurements. A missing measurement, unknown unit, unsupported type, unavailable comparison or missing mapping produces an explicit gap. `coverage` counts accepted slots, mapped slots, required fields and fields compared. A compared field can still differ. A gap takes precedence over review in the top-level status and preserves the original findings.

An independently incomplete profile can still omit an important characteristic. No comparator can reconstruct a customer choice missing from every source. Verify the mapping against the actual customer-facing definition before an integration.

## Structural contracts

The four current [Draft 2020-12 schemas](../schemas/) have internal references only.

- [Quote and build packet](../schemas/quote-v1.schema.json)
- [Exact basic result](../schemas/result-v1.schema.json)
- [Export requests, traces and history inputs](../schemas/handoff-v1.schema.json)
- [Explanation, mapping, trace, history and service reports](../schemas/report-v2.schema.json)

The [earlier report schema](../schemas/report-v1.schema.json) remains available to read archived outputs. The current history and service report formats are `handoff-review/2` and `service-record/2`. The input event format stays `handoff/1`. See [reviewing earlier records](history.md#reviewing-earlier-records).

Structural validation cannot decide whether two positions refer to the same agreement, whether a split balances, or whether an earlier approval applies. Use the semantic API after schema validation. Read [history and recovery](history.md) for evidence binding, staged allocations and as-built checks.
