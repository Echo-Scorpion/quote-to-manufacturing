"""Compare every seeded fictional input with its independently assigned status."""
from collections import Counter
import json
import os
from pathlib import Path
import subprocess

from heldout_cases import cases


def main():
    samples = cases()
    expected = Counter(status for _, status, _ in samples)
    if expected != {"match": 300, "review": 300}:
        raise ValueError(f"Unexpected case distribution {expected}")
    inputs = [json.dumps(packet, sort_keys=True, separators=(",", ":")) for packet, _, _ in samples]
    if len(set(inputs)) != len(samples):
        raise ValueError("Duplicate regression packet")
    result = subprocess.run(
        [os.environ.get("NODE", "node"), "tools/classify.mjs"],
        cwd=Path(__file__).resolve().parent.parent,
        input="\n".join(inputs) + "\n", capture_output=True, encoding="utf-8", check=True, timeout=90,
    )
    for (packet, status, category), actual in zip(samples, result.stdout.splitlines(), strict=True):
        if actual != status:
            raise ValueError(f"{packet['quote']['id']} ({category}) expected {status}, received {actual}")
    print(f"{len(samples)} synthetic comparisons agreed with the expected decisions")


if __name__ == "__main__":
    main()
