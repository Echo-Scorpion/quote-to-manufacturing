"""Reproduce the cabinet service input independently of the JavaScript library."""
from hashlib import sha256
import json
from pathlib import Path
import sys

SAMPLES = Path(__file__).resolve().parent.parent / "samples"


def content_id(value):
    # This fictional input contains only ASCII keys and integer JSON numbers.
    return sha256(json.dumps(value, sort_keys=True, separators=(",", ":")).encode()).hexdigest()


def build_case():
    base = json.loads((SAMPLES / "cabinet/input.json").read_text(encoding="utf-8"))
    events = []

    def add(kind, key, **data):
        e = dict(type=kind, id=key, seq=len(events) + 1, **data)
        events.append(e)
        return e

    identity = dict(position="01", plant="SHOP-A", job="J-004", serial="CAB-004")
    profile = base["profile"]
    profile["slots"].append(dict(slot="hinge", fields=[]))
    profile["revision"] = "2"
    door = base["source"]["entries"][0]["selections"][0]
    selected = dict(slot="door", part="PANEL", id="L1", document="options",
                    kind="included", qty=1, attributes=door["measurements"])
    hinge = dict(slot="hinge", part="H-01", kind="included", qty=1, group="pair")
    lines = [selected, dict(hinge, id="L2", document="options"), dict(hinge, id="L3", document="summary")]
    source = dict(format="quote-lines/1", id="CAB-08", revision="04", documents=["options", "summary"],
                  positions=[dict(position="01", decision="accepted", lines=lines)])
    acceptance = dict(reference="customer-04", supersedes=None, cancellations=[])
    add("accepted", "A", source=source, profile=profile, scope=[identity], **acceptance)
    builds = base["builds"]
    builds[0]["items"].append(dict(slot="hinge", part="H-02", qty=2))
    panel = dict(position="01", slot="door", optionPart="PANEL", perUnit=1, material="PANEL-BLANK",
                 id="P", unit="ea", path=["door", "cut"], attributes={"width": {"value": "0.62", "unit": "m"},
                                                                      "finish": "oak"})
    common = dict(position="01", slot="hinge", optionPart="H-02", unit="ea", sourceLines=["L2", "L3"])
    hardware = [dict(common, id="H", path=["hinge", "body"], material="BODY", perUnit=1),
                dict(common, id="S", path=["hinge", "fixing"], material="SCREW", perUnit=3)]
    engineering = dict(id="DOOR", revision="E02", appliesTo=[identity], occurrences=[panel] + hardware,
                       documents=[dict(id="DWG", revision="02", content="620 mm door with two replacement hinges")])
    snapshot = dict(source=source, profile=profile, scope=[identity], builds=builds, engineering=engineering,
                    acceptance=dict(id="A", **acceptance))

    def plan_line(occurrence, material, qty, copies):
        return dict(id="M-" + occurrence, material=material, qty=qty * copies, unit="ea",
                    sources=[dict(identity, occurrence=occurrence, slot="door" if copies == 1 else "hinge",
                                  qty=qty, copy=n, sourceLine="L1" if copies == 1 else f"L{n+1}")
                             for n in range(1, copies + 1)])

    plan = dict(id="PLAN", revision="1", snapshot=content_id(snapshot),
                lines=[plan_line("P", "PANEL-BLANK", 1, 1), plan_line("H", "BODY", 1, 2),
                       plan_line("S", "SCREW", 3, 2)])
    add("candidate", "B", acceptance="A", builds=builds, engineering=engineering, plan=plan)
    package = content_id(dict(rules="quote-build/1.1", snapshot=snapshot, plan=plan))
    target = dict(candidate="B", packageId=package)
    change = add("deviation", "VAR-C", **target, position="01", slot="hinge", reference="variance-2",
                 to="H-02", qty=2, **{"from": "H-01"})
    approval = add("approval", "ENG", **target, reference="signoff-E02", deviations=["VAR-C"])

    def material(occurrence, name, qty):
        return dict(occurrence=occurrence, material=name, unit="ea", qty=qty)

    for n in [1, 2]:
        copies = [dict(position="01", slot="hinge", copy=n)]
        items = [dict(identity, slot="hinge", part="H-02", copy=n,
                      materials=[material("H", "BODY", 1), material("S", "SCREW", 3)])]
        if n == 1:
            copies.insert(0, dict(position="01", slot="door", copy=1))
            items.insert(0, dict(identity, slot="door", part="PANEL", copy=1,
                                 attributes=dict(width=dict(value="620", unit="mm"), finish="oak"),
                                 materials=[material("P", "PANEL-BLANK", 1)]))
        attempt = add("attempt", f"send{n}", **target, stage=f"stage-{n}", approval="ENG", copies=copies)
        allocation = content_id(dict(attempt=attempt, approval=approval, deviations=[change]))
        add("receipt", f"rc{n}", attempt=f"send{n}", packageId=package, allocationId=allocation,
            outcome="committed", reference=f"released-{n}")
        add("observed", f"inspect{n}", attempt=f"send{n}", supersedes=None, items=items,
            reference=f"measured-{n}", receipt=f"released-{n}")
    return {"format": "handoff/1", "events": events}


if __name__ == "__main__":
    path = SAMPLES / "cabinet-service/input.json"
    output = json.dumps(build_case(), indent=2) + "\n"
    if "--check" in sys.argv:
        if output != path.read_text(encoding="utf-8"):
            raise SystemExit("Cabinet service sample is outdated")
    else:
        path.write_text(output, encoding="utf-8", newline="\n")
