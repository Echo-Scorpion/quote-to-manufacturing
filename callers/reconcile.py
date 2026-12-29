"""Independent Python client of the CLI. Verify the fictional records and content IDs."""
from hashlib import sha256
import json
import os
from pathlib import Path
import subprocess
import sys


def digest(value):
    # This example uses ASCII keys, safe whole numbers and no floating point.
    encoded = json.dumps(value, ensure_ascii=False, sort_keys=True, separators=(",", ":"))
    return sha256(encoded.encode("utf-8")).hexdigest()


def check(ok, reason):
    if not ok:
        raise ValueError(reason)


def reconcile(folder, cli):
    data = json.loads((folder / "input.json").read_text(encoding="utf-8"))
    events = {e["id"]: e for e in data["events"]}
    child = subprocess.run([os.environ.get("NODE", "node"), str(cli), "--replay", str(folder)],
                           capture_output=True, check=True, timeout=90)
    check(not child.stderr, "CLI diagnostics")
    report = json.loads(child.stdout)
    rules = "quote-build/1.1"
    check(report["rules"] == rules and report["format"] == "handoff-review/2", "report version")
    check(report["evidenceId"] == digest(dict(rules=rules, events=data["events"])), "history identity")
    check(report["status"] == "complete" and report["acceptance"] == "A4", "current status")
    check(report["rejected"] == [dict(id="LATE", code="stale_candidate")], "stale decision")
    check([r["id"] for r in report["timeline"]] == list(events), "missing event")
    check(report["timeline"][1]["acceptance"] == "A3", "proposal replaced acceptance")
    checks = {c["id"]: c["audit"] for c in report["candidates"]}
    check(checks["P3"]["review"]["comparison"]["issues"] ==
          [dict(position="01", slot="right", code="part_changed")], "first substitution")
    check(events["A3"]["source"]["reference_prices_minor"] == {"RAIL-A": 1500, "RAIL-B": 1500}, "equal prices")
    check(checks["P3"]["review"]["excluded"] == [dict(id="C1", document="total", kind="discount")],
          "commercial split")
    for key in ("P3", "P4", "P5"):
        event = events[key]
        accepted = events[event["acceptance"]]
        binding = {k: accepted[k] for k in ("id", "reference", "supersedes", "cancellations")}
        snapshot = dict(acceptance=binding, source=accepted["source"], profile=accepted["profile"],
                        scope=accepted["scope"], builds=event["builds"], engineering=event["engineering"])
        check(digest(snapshot) == event["plan"]["snapshot"] == checks[key]["snapshotId"], f"{key} snapshot")
        package = digest(dict(rules=rules, snapshot=snapshot, plan=event["plan"]))
        check(package == checks[key]["packageId"], f"{key} package")
    for key, expected in (("P4", {"left": 4, "right": 4}), ("P5", {"left": 2, "right": 6})):
        links = checks[key]["links"]
        check({r["slot"]: r["qty"] for r in links if r["material"] == "CLIP"} == expected, "allocation")
        check(len(links) == 3 and checks[key]["status"] == "match", "lost contribution")
    brake = next(r for r in checks["P5"]["links"] if r["slot"] == "brake")
    check([brake[k] for k in ("revision", "sourceLine", "serial", "engineeringRevision", "occurrence", "line")] ==
          ["04", "D3", "S-7", "E8", "O3", "M2"], "brake identity")
    check(brake["attributes"]["hand"] == "right", "wrong hand")
    check([s["stage"] for s in report["stages"]] == ["rails", "brake"], "stages")
    for stage in report["stages"]:
        attempt = events[stage["id"]]
        engineering = events[stage["candidate"]]["engineering"]
        drawings = digest(sorted(engineering["documents"], key=lambda d: d["id"]))
        for unit in stage["units"]:
            check(unit["engineering"] == engineering["id"] and unit["engineeringRevision"] == engineering["revision"]
                  and unit["drawingSetId"] == drawings, "committed drawing evidence")
        allocation = digest(dict(attempt=attempt, approval=events["OK8"], deviations=[]))
        check(stage["allocationId"] == allocation == stage["receipt"]["allocationId"], "different receipt")
        check(stage["receipt"]["outcome"] == "committed", "unknown release")
        check(stage["observations"][-1]["status"] == "match", "as-built discrepancy")
    return report


if __name__ == "__main__":
    root = Path(__file__).resolve().parent.parent
    folder = Path(sys.argv[1]) if len(sys.argv) > 1 else root / "samples/history"
    cli = Path(sys.argv[2]) if len(sys.argv) > 2 else root / "cli.mjs"
    print(json.dumps(reconcile(folder, cli), separators=(",", ":")))
