"""Check Draft 2020-12 contracts against real calls and independent invalid shapes."""
from copy import deepcopy
from collections import Counter
import json
import os
from pathlib import Path
import subprocess

from jsonschema import Draft202012Validator

ROOT = Path(__file__).resolve().parent.parent


def validate_examples():
    validators = {}
    counts = Counter()
    for kind in ("quote", "result", "handoff", "report"):
        version = 2 if kind == "report" else 1
        schema = json.loads((ROOT / f"schemas/{kind}-v{version}.schema.json").read_text(encoding="utf-8"))
        if schema["$id"] != f"urn:quote-to-manufacturing:{kind}:{version}":
            raise ValueError("Wrong contract identity")
        Draft202012Validator.check_schema(schema)
        validators[kind] = Draft202012Validator(schema)
    legacy = json.loads((ROOT / "schemas/report-v1.schema.json").read_text(encoding="utf-8"))
    Draft202012Validator.check_schema(legacy)
    result = subprocess.run([os.environ.get("NODE", "node"), "tools/schema-samples.mjs"], cwd=ROOT,
                            capture_output=True, check=True, timeout=90)
    examples = {}
    for line in result.stdout.decode().splitlines():
        row = json.loads(line)
        kind, label, value = row["schema"], row["label"], row["value"]
        errors = list(validators[kind].iter_errors(value))
        if errors:
            narrowed = errors[0]
            while narrowed.context:
                narrowed = max(narrowed.context, key=lambda err: len(err.absolute_path))
            raise ValueError(f"{kind}/{label} {narrowed.json_path} {narrowed.message[:240]}")
        counts[kind] += 1
        examples[(kind, label)] = value
    if not all(counts[k] >= n for k, n in (("quote", 8), ("result", 8), ("report", 20), ("handoff", 5))):
        raise ValueError(f"Unexpected example counts {counts}")
    swap = "02-same-price-swap"
    if examples[("result", swap)]["issues"][0]["code"] != "part_changed":
        raise ValueError("Structurally valid substitution was missed")
    if Draft202012Validator(legacy).is_valid(examples[("report", "history")]):
        raise ValueError("New history falsely validated as an earlier report")
    invalid = [
        ("quote", swap, ("quote", "revision"), 3),
        ("quote", swap, ("builds", 0, "items", 0, "qty"), 0),
        ("quote", swap, ("builds", 0, "items", 0, "qty"), 2**53),
        ("quote", swap, ("quote", "positions", 0, "decision"), "offered"),
        ("quote", swap, ("quote", "id"), "  "),
        ("quote", swap, ("builds", 0, "items", 0, "width"), "620"),
        ("result", swap, ("status",), "match"),
        ("result", swap, ("issues", 0, "slot"), None),
        ("result", swap, ("issues", 0, "code"), "allowed"),
        ("handoff", "cabinet", ("source", "entries", 0, "won"), 1),
        ("handoff", "cabinet", ("builds", 0, "items", 0, "attributes", "width", "value"), 620),
        ("handoff", "rail", ("plan", "snapshot"), "truncated"),
        ("handoff", "rail", ("plan", "lines", 0, "sources", 0, "copy"), 0),
        ("handoff", "history", ("events", 0, "type"), "approve_anything"),
        ("handoff", "history", ("events", 10, "outcome"), "probably"),
        ("handoff", "history", ("events", 9, "copies"), []),
        ("report", "history", ("rules",), "earlier"),
        ("report", "history", ("status",), "authorized"),
        ("report", "history", ("format",), "handoff-review/1"),
        ("report", "history", ("stages", 0, "units", 0, "drawingSetId"), "unknown"),
        ("report", "unexpected-serial", ("observedElsewhere", 0, "observations"), []),
        ("report", "cabinet-service-service", ("stages", 0, "accepted", 0, "copy"), -1)
    ]
    for kind, label, path, bad in invalid:
        obj = deepcopy(examples[(kind, label)])
        node = obj
        for part in path[:-1]:
            node = node[part]
        node[path[-1]] = bad
        if validators[kind].is_valid(obj):
            raise ValueError(f"Did not reject {kind} {label} {path} = {bad!r}")
    print(f"4 current and 1 legacy Draft 2020-12 contracts, {dict(counts)}, {len(invalid)} malformed variants rejected")


if __name__ == "__main__":
    validate_examples()
