# Troubleshooting a handoff

Start from the [rail swap](../examples/02-same-price-swap/input.json). Run `node cli.mjs examples/02-same-price-swap` at the source root and compare stdout with [the expected result](../expected/02-same-price-swap.json). This isolates the runtime and working directory from your export.

| Symptom | Check next |
| --- | --- |
| Cannot read `input.json` | Pass the **directory** containing that exact filename. Quote paths with spaces. Use a regular UTF-8 file of at most 16 MiB. |
| Exit code 1, blank stdout | Read stderr. Correct the source field at the indicated path, then export again. Check duplicate keys, duplicate identities, unsupported fields and fractional numbers. Keep `"01"` as text. |
| Exit code 0 with `review` | The comparison ran and found a difference. Run `--explain` on the basic packet. Check the position before the slot. A wrong revision suppresses slot findings at that position. |
| A width change seems invisible | Use `--export` with the profile and both measurements. The basic comparison covers slots, parts and quantities. It cannot compare discarded attributes. |
| `incomplete` despite matching parts | Inspect gaps and coverage. Confirm both sides supplied every required characteristic and the profile defines the units. Never default an unknown unit. |
| `stale` with no links | Read the original snapshot, plan and engineering revision together. Ask the plan owner for a fresh candidate. Replacing a recorded digest would hide the change. |
| `pending_reconciliation` | Check the original attempt in the authoritative system before any retry. Preserve the receipt and history. See [recovery](history.md#recover-safely). |
| The browser shows HTML source | Save the full [viewer](../review.html) locally and open that file in a modern browser with JavaScript enabled. GitHub displays the file as source. |
| A package or test command cannot find tools | Run developer checks from a source checkout with the [development prerequisites](../CONTRIBUTING.md#full-verification). The local npm archive contains the runtime, examples and package tests. |

For interface details, see the [API reference](contract.md). If a problem persists, share only a minimal fictional reproduction. Reports and diagnostic paths can reveal order data.
