"""Repeat the independently labelled packets through a richer fictional workflow.

The transformation never receives a label. Expected contributions come from the
sales lines and an independent expansion. A Node worker receives histories only.
"""
from collections import Counter
from copy import deepcopy
from hashlib import sha256
import json
import os
from pathlib import Path
import subprocess
import tempfile

from heldout_cases import cases
from cabinet_case import content_id

ROOT = Path(__file__).resolve().parent.parent


def linked_items(packet, number):
    """Only a unique build referring to this exact acceptance is comparable."""
    quote = packet["quote"]
    builds = [b for b in packet["builds"] if b["position"] == number]
    if len(builds) != 1 or (builds[0]["quote"], builds[0]["revision"]) != (quote["id"], quote["revision"]):
        return {}
    return {item["slot"]: item for item in builds[0]["items"]}


def expected_links(packet, all_copies):
    """The supplied drawing describes the original selected part and copy count."""
    failures = {}
    for pos in packet["quote"]["positions"]:
        if pos["decision"] != "accepted":
            continue
        number = pos["position"]
        items = linked_items(packet, number)
        for item in pos["included"]:
            slot = item["slot"]
            proposed = items.get(slot)
            if proposed is None:
                code = "unlinked_occurrence"
            elif proposed["part"] != item["part"]:
                code = "occurrence_changed"
            elif proposed["qty"] != item["qty"]:
                code = "source_allocation"
            else:
                continue
            failures[(number, slot)] = [number, slot, number+"-"+slot, code]
    intact = [r for r in all_copies if (r[2], r[3]) not in failures]
    # Every withheld claim should be reported explicitly, including its copy ID.
    withheld = [[r[10], r[12]] for r in all_copies if (r[2], r[3]) in failures]
    return dict(links=content_id(sorted(intact)), count=len(intact),
                blocked=sorted(failures.values()), withheld=sorted(withheld))


def characteristics(packet):
    """One side selection per accepted slot, including blocked positions."""
    quote = packet["quote"]
    rows, gaps = [], []
    for pos in quote["positions"]:
        if pos["decision"] != "accepted":
            continue
        number = pos["position"]
        slots = linked_items(packet, number)
        for item in pos["included"]:
            slot = item["slot"]
            rows.append([number, slot, {"side": slot}, {"side": slot} if slot in slots else None])
            if slot not in slots:
                gaps.append([number, slot, "unavailable_characteristics", "proposed", None])
    n = len(rows)
    return dict(required=n, compared=n-len(gaps), mappedSlots=n, acceptedSlots=n), content_id([sorted(rows), sorted(gaps)])


def lifecycle(history, category):
    """Expected states and reasons, independent of replay and link expansion."""
    if category == "valid":
        states = ["accepted", "awaiting_approval", "reviewed", "pending_reconciliation",
                  "partially_released", "partially_released", "pending_reconciliation",
                  "awaiting_observation", "complete"]
        rejected = [None]*9
    else:
        # Unexpected or offered equipment can leave all required links intact.
        # The other faults lose at least one applicable occurrence or allocation.
        finding = "review" if category in ("extra", "deferred", "offer") else "incomplete"
        states = ["accepted"] + [finding]*3 + ["requires_reconciliation"]*5
        rejected = [None, None, "unresolved_package"] + [
            "unresolved_package", "receipt_conflict", "unreleased_observation"]*2
    return [[event["seq"], event["id"], state, reason] for event, state, reason in
            zip(history["events"], states, rejected, strict=True)]


def expanded(packet):
    quote = packet["quote"]
    documents = quote["documents"]
    profile = dict(id="mounts", revision="01", slots=[
        dict(slot=s, fields=[dict(key="side", type="text")]) for s in "LRC"
    ])
    positions, scope, occurrences, claims, expected = [], [], [], [], []
    allocations = [[], []]
    observed = [[], []]
    released = [[], []]
    for p in quote["positions"]:
        number = p["position"]
        included = p["decision"] == "accepted"
        lines = []
        positions.append(dict(position=number, decision=p["decision"], lines=lines))
        target = dict(position=number, plant="S", job=f"job-{number}", serial=f"unit-{number}")
        if included:
            scope.append(target)
        for item in p["included"]:
            slot, part, qty = item["slot"], item["part"], item["qty"]
            key = number + "-" + slot
            ids = [key + "-1"] + [key + "-2"] * (qty - 1)
            attrs = {"side": slot}
            for i, (line, amount) in enumerate(Counter(ids).items()):
                lines.append(dict(id=line, group=key, slot=slot, kind="included", part=part,
                                  qty=amount, attributes=attrs, document=documents[i % len(documents)]))
            if not included:
                continue
            per_unit = 2 if slot == "C" else 1
            path = [slot, "mount"]
            occurrences.append(dict(id=key, position=number, slot=slot, optionPart=part, sourceLines=ids,
                                    path=path, attributes=attrs, material="PIN", unit="ea", perUnit=per_unit))
            for copy, line in enumerate(ids, 1):
                stage = len(claims) % 2
                document = documents[(0 if copy == 1 else 1) % len(documents)]
                claims.append(dict(target, occurrence=key, slot=slot, copy=copy, qty=per_unit, sourceLine=line))
                allocations[stage].append(dict(position=number, slot=slot, copy=copy))
                observed[stage].append(dict(target, slot=slot, copy=copy, part=part, attributes=attrs,
                                            materials=[dict(occurrence=key, material="PIN", unit="ea", qty=per_unit)]))
                expected.append([quote["id"], quote["revision"], number, slot, part, line, target["job"],
                                 target["serial"], "S", "M1", key, path, copy, "PIN", "ea", per_unit, "all",
                                 document, "MP", "1", "kit", attrs, part, [line]])
                released[stage].append(dict(
                    target, slot=slot, copy=copy, part=part, selectedPart=part, sourceLine=line,
                    sourceDocument=document, engineering="kit", engineeringRevision="M1",
                    attributes=attrs, paths=[dict(occurrence=key, path=path)],
                    materials=[dict(occurrence=key, material="PIN", unit="ea", qty=per_unit)]))
        for i, row in enumerate(p["offered"]):
            lines.append(dict(row, id=f"offer-{number}-{i}", kind="offered", document=documents[0]))
        lines.append(dict(id=f"discount-{number}", kind="discount", minor=-10, document=documents[-1]))
    source = dict(quote, format="quote-lines/1", positions=positions)
    builds = [dict(b, items=[dict(item, attributes=dict(side=item["slot"])) for item in b["items"]])
              for b in packet["builds"]]
    engineering = dict(id="kit", revision="M1", appliesTo=scope, occurrences=occurrences,
                       documents=[dict(id="sheet", revision="M1", content="one pin per side, two per clip")])
    events = []

    def add(kind, key, **fields):
        e = dict(type=kind, id=key, seq=len(events) + 1, **fields)
        events.append(e)
        return e

    acceptance = dict(reference="signed", supersedes=None, cancellations=[])
    add("accepted", "A", source=source, profile=profile, scope=scope, **acceptance)
    snapshot = dict(source=source, builds=builds, profile=profile, scope=scope, engineering=engineering,
                    acceptance=dict(id="A", **acceptance))
    total = sum(c["qty"] for c in claims)
    plan = dict(id="MP", revision="1", snapshot=content_id(snapshot), lines=[
        dict(id="all", material="PIN", qty=total, unit="ea", sources=claims)
    ])
    add("candidate", "B", acceptance="A", builds=builds, engineering=engineering, plan=plan)
    package = content_id(dict(rules="quote-build/1.1", snapshot=snapshot, plan=plan))
    bound = dict(candidate="B", packageId=package)
    approval = add("approval", "review", **bound, reference="engineering", deviations=[])
    stages = []
    for stage in [0, 1]:
        event = add("attempt", f"send-{stage}", **bound, stage=str(stage), approval="review",
                    copies=allocations[stage])
        identifier = content_id(dict(attempt=event, approval=approval, deviations=[]))
        receipt = add("receipt", f"rc-{stage}", attempt=event["id"], allocationId=identifier, packageId=package,
                      outcome="committed", reference=f"receipt-{stage}")
        inspection = add("observed", f"obs-{stage}", attempt=event["id"], reference=f"observed-{stage}",
                         receipt=f"receipt-{stage}", supersedes=None, items=observed[stage])
        drawings = content_id(engineering["documents"])
        stages.append(dict(event, acceptance="A", allocationId=identifier, deviations=[], receipt=receipt,
                           units=[dict(unit, drawingSetId=drawings) for unit in released[stage]],
                           observations=[dict(inspection, status="match", differences=[], gaps=[])]))
    return dict(format="handoff/1", events=events), expected, content_id(stages)


def grade(report, label):
    status, category, expected, count, coverage, fields, stages, history_id, timeline = label
    if report["coverage"] != coverage or report["fields"] != fields:
        raise ValueError(f"Missing or misattributed characteristic or gap in {category}")
    if (report["historyId"] != history_id or report["timeline"] != timeline
            or report["state"] != timeline[-1][2]):
        raise ValueError(f"Unexpected event or state in {category}: {report['timeline']}")
    if report["material"] != expected:
        raise ValueError(f"Incorrect links or disputed copies in {category}")
    if status == "match":
        if (report["state"] != "complete" or report["stages"] != 2
                or report["decision"] != "match" or not report["signed"]):
            raise ValueError(f"False hold for {category} with {count} contributions")
        if expected["count"] != count:
            raise ValueError("Silent material lineage error")
        if report["stageEvidence"] != stages:
            raise ValueError("Physical copies, stage, approval, observation or receipt changed")
    elif report["decision"] != "review" or report["stages"] or report["signed"]:
        raise ValueError(f"Missed discrepancy or accepted an unresolved package in {category}")


def negative_controls(samples):
    """Challenge the grader using altered copies of actual worker responses."""
    changes = [
        ("extra", ("state",), "complete", "Unexpected event"),
        ("extra", ("material", "links"), "0"*64, "Incorrect links"),
        ("slot", ("material", "withheld"), [], "Incorrect links"),
        ("slot", ("material", "blocked"), [], "Incorrect links"),
        ("revision", ("coverage", "compared"), 999, "Missing or misattributed"),
        ("revision", ("fields",), "0"*64, "Missing or misattributed"),
        ("valid", ("stageEvidence",), "0"*64, "Physical copies"),
        ("valid", ("signed",), False, "False hold"),
        ("valid", ("historyId",), "0"*64, "Unexpected event"),
        ("valid", ("timeline", 1, 2), "complete", "Unexpected event"),
    ]
    for category, path, value, reason in changes:
        original, label = samples[category]
        changed = deepcopy(original)
        target = changed
        for key in path[:-1]:
            target = target[key]
        target[path[-1]] = value
        try:
            grade(changed, label)
        except ValueError as error:
            if not str(error).startswith(reason):
                raise
        else:
            raise ValueError(f"Grader accepted corrupted {category} record at {path}")
    return len(changes)


def main():
    labels = []
    stream_id = sha256()
    with tempfile.TemporaryFile() as stream:
        for packet, status, category in cases():
            history, copies, stages = expanded(packet)
            line = (json.dumps(history, separators=(",", ":")) + "\n").encode()
            stream.write(line)
            stream_id.update(line)
            coverage, fields = characteristics(packet)
            expected = expected_links(packet, copies)
            history_id = content_id(dict(rules="quote-build/1.1", events=history["events"]))
            labels.append((status, category, expected, len(copies), coverage, fields, stages, history_id,
                           lifecycle(history, category)))
        stream.seek(0)
        result = subprocess.run([os.environ.get("NODE", "node"), "tools/split-report.mjs"],
                                cwd=ROOT, stdin=stream, stdout=subprocess.PIPE, check=True, timeout=360)
    counts = Counter()
    samples = {}
    for row, label in zip(result.stdout.splitlines(), labels, strict=True):
        status, category, expected, count, coverage, _, _, _, timeline = label
        report = json.loads(row)
        grade(report, label)
        samples.setdefault(category, (report, label))
        counts[status] += 1
        counts["characteristics"] += coverage["required"]
        counts["compared"] += coverage["compared"]
        counts["explicitGaps"] += coverage["required"] - coverage["compared"]
        counts["eventOutcomes"] += len(timeline)
        if status == "match":
            counts["verifiedContributions"] += count
            counts["committedStages"] += 2
        else:
            counts["intactOnReview"] += expected["count"]
            counts["withheldOnReview"] += len(expected["withheld"])
    if counts["match"] != 300 or counts["review"] != 300:
        raise ValueError("Unbalanced trial")
    if counts["characteristics"] != counts["compared"] + counts["explicitGaps"]:
        raise ValueError("Characteristic denominator does not reconcile")
    if counts["eventOutcomes"] != 5400 or counts["committedStages"] != 600:
        raise ValueError("Incomplete staged history coverage")
    if counts["intactOnReview"] + counts["withheldOnReview"] != counts["verifiedContributions"]:
        raise ValueError("Paired handoffs do not account for the same copies")
    print(json.dumps(dict(counts, rejectedGraderMutations=negative_controls(samples),
                          streamSHA256=stream_id.hexdigest())))


if __name__ == "__main__":
    main()
