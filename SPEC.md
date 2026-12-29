# First milestone · Validate a quote handoff

**Question.** A customer accepted one specific configuration. Does the manufacturing handoff implement it exactly once? Every example is fictional. Do not infer a sale from a PDF or from a list price.

## Input and identity

Read `input.json`. A `quote` has a text `id` and `revision`, a list of supporting `documents` and one or more `positions`. Each position has its own text `position`, `decision` of `accepted` or `deferred`, approved `included` items, and separately `offered` items. The latter were proposed and remain outside the accepted configuration.

Each build has `position`, `quote`, `revision` and `items`. Items on both sides contain a stable `slot`, `part` and positive whole `qty`. Preserve leading zeros in all identifiers. The same part can occur in multiple slots. Reject ambiguous duplicate quote positions or duplicate slots within a list before comparison. The optional `reference_prices_minor` map is illustrative. A same-price replacement can still be wrong.

## Comparison order

1. Group builds by position. Iterate the union of quote positions and build positions in ascending text order. Emit at most one position-level issue if the handoff cannot be compared. Its `slot` is null. Use the first applicable rule below.
2. For a comparable build, examine the union of included slots and installed slots, sorted by slot text. Report at most one issue per slot. The order of input documents or item rows has no effect.
3. An offered but absent option is normal. An offer becomes required only through an accepted revision that includes it. Separate document references for the same sale do not multiply accepted positions.

| Position condition, in priority order | Code |
| --- | --- |
| More than one build for a position | `duplicate_build` |
| Build has no matching quote position | `unknown_position` |
| Build against a deferred position | `deferred_position` |
| Accepted position lacks a build | `missing_build` |
| Referenced quote ID differs | `quote_mismatch` |
| Referenced revision differs | `revision_mismatch` |

Skip a deferred position with no build. When an installed slot is absent from included items, use `offered_only` if its slot, part and quantity exactly match an offer, otherwise `extra_slot`. For an included slot use `missing_slot` if absent, `part_changed` if the part differs, or `quantity_changed` if only quantity differs.

## Output

Return the quote ID as `quote`, a sorted array `accepted_positions`, ordered `issues` and `status` of `review` when issues exist or `match` otherwise. Each issue includes only `position`, `slot` and `code`. A stale revision stops the comparison for that position, avoiding misleading cascades of missing options.

Expose a pure comparison function and a thin file adapter. Keep prices, discount calculations, approvals, actual release, inventory reservations and vendor-specific configuration outside the first version. A human reviewer should distinguish a missing position from a wrong part inside one position.

## Command-line contract and verification

Read the single directory argument in the [CLI example](README.md#try-the-rail-swap). It may be an absolute path containing spaces. Use only the files in that directory. Preserve the inputs. The directory name has no domain meaning. Emit exactly one UTF-8 JSON object on stdout. Send human diagnostics to stderr. Expected business findings and documented invalid packets produce their specified JSON with exit code zero. Unknown file, shape or runtime failures outside this profile should return a nonzero exit and a useful diagnostic.

`python verify.py` checks readability, including paired files, CSV shape and duplicate JSON keys. `python verify.py --run node cli.mjs` runs the implementation separately on fresh copies of all 8 input sets. Object key order is immaterial. Field presence, values, JSON types and array order must agree. The harness checks input preservation. The 30-second per-example allowance applies only to this tiny acceptance suite.

The [rule tests](test/rules.test.mjs) also vary item order and document order without altering the answer. Changing the quote ID on one build while retaining its revision produces one quote-level discrepancy for that position.

The [examples](examples/) and [expected answers](expected/) cover selected cases. They do not establish full correctness or business approval. Document the assumptions behind any extension.
