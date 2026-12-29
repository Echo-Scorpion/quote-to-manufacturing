# Trace a change through completion

A quotation revision, an engineering revision, a material plan, a physical release and a measured result have different identities. Keep their original records. A report describes supplied evidence. The owning systems retain every commercial and release decision.

## The worked history

Run `node cli.mjs --replay samples/history`. Compare the [15 input events](../samples/history/input.json) with the [expected decisions](../samples/history/decision.json). All identifiers are fictional.

| Evidence | What the reviewer should see |
| --- | --- |
| A3 and D4 | Revision 03 is accepted. Revision 04 is only a proposal. Two documents and a discount describe one accepted position. |
| P3 | The right rail was changed from RAIL-B to RAIL-A at the same reference price. The brake is still an offer. |
| A4 | A new acceptance replaces A3. The right-hand brake is now included. |
| P4 and OK7 | Revision E7 restores the rail and assigns four clips to each side. The external approval refers to this specific package. |
| P5, LATE and OK8 | E8 assigns two left and six right clips. Both plans total eight. LATE refers to P4 and is rejected. Only OK8 refers to the new package. |
| Two attempts and two receipts | The two rails commit first. The brake commits separately. A pending attempt reserves no stock in this library. |
| Two observations | The actual parts, right-hand selection and consumed materials match the recorded stages. The result is `complete`. |

Use [the planner](../callers/planner.mjs) and [the reconciliation client](../callers/reconcile.py) as complete callers. The JavaScript client exercises the public package. The Python client calls the executable and independently reconstructs the content IDs for the fictional input.

## Construct evidence

Use the accepted event from the authoritative source and the proposed build and engineering export. For an existing candidate, preserve the supplied snapshot ID and check it directly.

```js
import { readFile } from 'node:fs/promises';
import { parsePacket, snapshotFor, trace, replay, serviceRecord } from './index.mjs';

const history = parsePacket(await readFile('samples/history/input.json', 'utf8'));
const accepted = history.events.find(e => e.id === 'A4');
const candidate = history.events.find(e => e.id === 'P5');
const snapshot = snapshotFor(accepted, candidate);
const audit = await trace({ snapshot, plan: candidate.plan });
console.log(audit.status, audit.links.map(l => [l.slot, l.occurrence, l.line, l.qty]));
const ledger = await replay(history);
console.log(ledger.rejected);
const recorded = await serviceRecord(history, { plant: 'P-1', serial: 'S-7' });
console.log(recorded.status, recorded.stages.map(s => s.receipt));
```

When producing a **new** plan, its owner records `await fingerprint(snapshot)` as `plan.snapshot` at planning time. Computing it again to repair a stale input would destroy the evidence of drift. To review changed evidence, keep the old snapshot and produce a new candidate. Standalone `trace` accepts an unbound snapshot for preflight comparison. A replayed candidate is always bound to the accepted event ID, reference, supersession and cancellations.

| ID | Bound evidence |
| --- | --- |
| `snapshotId` | Source, profile, builds, plant/job/serial scope, engineering documents and BOM plus acceptance binding when present |
| `packageId` | Rules version, exact snapshot and exact plan including line IDs and contributions |
| `allocationId` | Attempt including sequence, stage and copy list, named approval and ordered deviation records |
| `evidenceId` | Rules version and the ordered, deduplicated event stream, including rejected events |

The rules version is `quote-build/1.1`. Recompute a content reference with SHA-256 over the UTF-8 output of compact JSON serialization. The implementation recursively sorts object keys using JavaScript text order, rebuilds objects and uses `JSON.stringify`. JavaScript integer-index keys therefore serialize in numeric order. Array order and original text remain significant. A change in row order preserves the semantic decision but changes the exact snapshot. Use the supplied function on plain JSON data with well-formed text and safe whole numbers. It rejects sparse arrays, hidden fields, accessors, cyclic data and unsupported JavaScript values. The independent Python example is restricted to its known ASCII, non-index keys and integer values.

A digest provides content identity. It cannot prove authenticity, identity of a human approver, chronological completeness of an upstream export or that production actually followed a drawing. Use an authoritative event store and verified decision references. Keep a trusted copy of the history ID with the reviewed evidence. A refresh must read and recheck the exact package and allocation in the owning system at its transaction boundary.

## Reviewing earlier records

Version 0.2.0 adds engineering and drawing identity to each released copy, checks the capacity of an implicit single-line allocation and retains disputed serial observations across stages. It also tracks revocations of superseded approvals and conflicting changes to the scope of a released unit. Use the [current report schema](../schemas/report-v2.schema.json) for these records. The [previous schema](../schemas/report-v1.schema.json) describes historical 0.1.0 output.

Keep earlier events, reports and the original producing version together. An approval issued under `quote-build/1.0` fails the current package identity check. Never rewrite an old approval, allocation or receipt to pass the new checks. Reconcile earlier commitments with their owner before using a replacement package. The two bundled fictional histories contain fresh example records for the current rules.

## Follow material demand

The [rail plan](../samples/rail-plan/input.json) models one plant, job and serial per accepted position in a snapshot. A serial must be unique within a plant. The engineering applicability set must equal that scope. Each BOM occurrence has a distinct ID and a path unique within its position. Its path begins with the selected slot. Its option part and normalized customer attributes must agree with the proposed build. Each occurrence declares the exact whole material quantity per finished copy in an explicit unit. The engineering owner supplies expanded paths and per-copy quantities for multi-level BOMs.

Each proposed copy produces one expected contribution per applicable occurrence. Each plan source repeats the position, slot, job, serial, occurrence, one-based copy and quantity. Declare the plant for plans spanning multiple plants. For a split across commercial lines, engineering must supply the ordered source line IDs for the copies and the plan must repeat the chosen line for each contribution. Different occurrences for the same slot must agree on the allocation. A material line can consolidate many contributions. Its material, unit and total must reconcile with its sources, and each expected contribution must be present exactly once.

The checker rejects duplicate identities and reports lost, duplicated and reassigned copies even at equal totals. A stale plan yields no trace links. For other discrepancies, valid links can coexist with unresolved items. Inspect the entire status and issues before relying on any links. The default expansion limit is 100,000 contributions per snapshot. A plan for several jobs can span positions within one quote. The library does not silently join different quotes or explode a live BOM.

Each link identifies just the sales line that contributed its copy. The full set of split lines remains in the configuration evidence. Duplicate claims withdraw the disputed link even when the first claim was correct. If the proposed count differs from the accepted quantity, the whole occurrence lacks an exact allocation. Its links are withheld even when there is just one sales line.

## Event contract

A history has format `handoff/1`. Each event has a unique text ID, a type and a contiguous positive sequence beginning at 1. An exact retransmission is idempotent. Reusing an ID with changed evidence or skipping sequence numbers invalidates the stream. Preserve source events alongside the report. A structurally malformed request raises an error. Business events that fail a transition appear in `rejected` and in the timeline.

| Event | Required interpretation |
| --- | --- |
| `proposal` | Keep a draft for the same quote. The accepted revision stays current. |
| `accepted` | Supply the explicit reference, source, profile and scope. Name the previous acceptance in `supersedes`, or use null at the start. Supply one cancellation reference per removed position. |
| `candidate` | Identify the current acceptance and supply builds, engineering and the material plan. Every replacement starts with fresh decision requirements. |
| `deviation` | Name one part change, direction, position, slot, exact unchanged quantity and package. A deviation never waives a quantity, characteristic, material or scope mismatch. |
| `approval` | Record an external decision for the exact candidate and package, with the full set of applicable deviation IDs. Use an empty array for an exact match. |
| `revoked` or `withdrawn` | Preserve an external reversal. A reversal affecting a committed stage requires reconciliation, including after a newer candidate arrives. |
| `attempt` | Record the actual externally initiated stage, candidate, package, approval ID and distinct copies. The report exposes the pending allocation ID. |
| `receipt` | Reference the attempt, package, allocation and authoritative outcome. A confirmed `not_committed` permits another recorded attempt. Only `committed` counts copies as released. |
| `observed` | Cite the committed receipt, attempt, inspection reference and measured copy evidence. A correction names the previous observation in `supersedes`. Preserve all earlier inspections. |

### Recover safely

- **Unknown outcome.** While a receipt is missing, the state is `pending_reconciliation`. Consult the authoritative system using the original attempt identity. A timeout proves neither success nor failure. Never issue an automatic retry from this report.
- **Changed authority.** A replacement acceptance that arrives while a reply is pending stays current. A subsequent positive receipt for the old package remains visible and needs reconciliation. A rejected successor with missing cancellation evidence can still dispute the scope of an outstanding attempt. If that attempt commits, the conflict blocks later stages. A confirmed negative receipt clears the dispute for that attempt. Historical stages retain their original approvals, drawings and observations.
- **Cancellation.** A replacement acceptance can remove uncommitted positions with explicit references. A committed serial cannot disappear, move to another position or be silently recast as a different item. Resolve conflicts through the authority and reconstruct from its verified evidence.
- **Staged production.** Count copies, not documents. Two stages cannot release the same plant, serial, slot and copy. Repeated physical allocations, attempts for unknown copies and another stage after an observed discrepancy are rejected.
- **Completion.** All required copies need a committed receipt and a matching latest inspection. `complete_with_deviation` keeps the original difference and decision visible. An unexpected commitment or disputed evidence requires reconciliation. Never infer permission from a status.

Each correction needs a distinct inspection reference. An attempted change to an already committed serial creates a reconciliation conflict and stops later allocations, even when a cancellation reference is missing. An approval used for an earlier stage can still be revoked after a deviation was withdrawn. Its reversal requires reconciliation regardless of the order of those two events.

A committed unit retains its original source line, engineering ID and revision, paths and `drawingSetId`. The last field is the fingerprint of all supplied engineering documents sorted by document ID, including each revision and the document content. This model treats the drawings as applicable to every copy in the package. Changed drawing evidence requires reconciliation even when the part numbers, paths and totals stay the same. If a change in a later stage affects only some units, the engineering owner must supply separate applicability evidence. Removing an unrelated, uncommitted position with unchanged drawings is covered by the cancellation example in the tests.

## Service after a catalog change

Open [the cabinet history](../samples/cabinet-service/input.json) or choose **Cabinet service history** in [Handoff review](../review.html). Select `SHOP-A / CAB-004`. The source recorded 62 cm and the engineering drawing used 0.62 m. Production recorded 620 mm. Two H-01 hinges became H-02 under VAR-C. Each copy has a separate body and three screws. The two copies came from different sales lines and different stages.

The service API follows the original stage, serial, source lines, selected values, inspected values, decision and consumed materials. It uses the historical profile even if today's catalog has changed. The serial status and whole-history status are separate. `unknown_serial` means no committed copy for that plant and serial. `incomplete` needs observations. `as_built_review` indicates a gap or difference in recorded work. Scope the caller's access independently before exposing any records.

`stages` contains only stages that committed a copy for the requested plant and serial. `observedElsewhere` retains inspections that named the serial in another stage. An active entry raises `as_built_review` even for a serial that has no committed copy. A later correction can clear the discrepancy. The original inspection stays visible alongside the correction, with no change to the set of released units.
