"""Verify a local archive and two callers in an offline, empty temporary project."""
from hashlib import sha256
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tarfile
import tempfile

ROOT = Path(__file__).resolve().parent.parent
NODE = os.environ.get("NODE", "node")
NPM = shutil.which("npm.cmd" if os.name == "nt" else "npm")
ALLOWED = {
    "README.md", "SPEC.md", "index.mjs", "index.d.mts", "package.json", "cli.mjs", "verify.py",
    "LICENSE", "NOTICE", "THIRD_PARTY.md", "SECURITY.md", "CONTRIBUTING.md", "CODE_OF_CONDUCT.md",
    "review.html", "callers/planner.mjs", "callers/reconcile.py",
    "tools/run-tests.mjs",
    "docs/contract.md", "docs/history.md", "docs/troubleshooting.md", "docs/same-price-swap.png",
}
ALLOWED.update(f"lib/{name}.mjs" for name in (
    "characteristics compare contract demand events explain export fingerprint json observe replay sales service trace"
).split())
ALLOWED.update(f"test/{name}.test.mjs" for name in (
    "authority boundaries cabinet cli comparison evidence explain exports history lineage recovery rules service staging trace"
).split())
ALLOWED.update(f"schemas/{name}-v1.schema.json" for name in ["quote", "result", "handoff", "report"])
ALLOWED.add("schemas/report-v2.schema.json")
for n, slug in enumerate(("one-order-two-documents same-price-swap option-not-accepted old-revision "
                           "duplicate-position deferred-build multiple-differences two-accepted-positions").split(), 1):
    ALLOWED.update([f"examples/{n:02}-{slug}/input.json", f"expected/{n:02}-{slug}.json"])
for name in ["cabinet", "cabinet-service", "history", "rail-plan"]:
    ALLOWED.update([f"samples/{name}/input.json", f"samples/{name}/decision.json"])


def require(condition, error):
    if not condition:
        raise ValueError(error)


def verify_names(names):
    require(len(names) == len(set(names)), "archive contains duplicate paths")
    if set(names) != ALLOWED:
        raise ValueError(f"Extra {sorted(set(names) - ALLOWED)}. Missing {sorted(ALLOWED - set(names))}")


def inspect_archive(file):
    with tarfile.open(file, mode="r:gz") as package:
        members = package.getmembers()
        for member in members:
            require(member.isfile() and member.name.startswith("package/"), f"unexpected {member.name}")
        verify_names([m.name.removeprefix("package/") for m in members])
        for member in members:
            name = member.name.removeprefix("package/")
            data = package.extractfile(member).read()
            require(data == (ROOT / name).read_bytes(), f"archive bytes differ for {name}")
    manifest = json.loads((ROOT / "package.json").read_text(encoding="utf-8"))
    require(manifest["private"] is True, "registry publication must remain disabled")
    require(manifest["license"] == "Apache-2.0", "incorrect package license")
    require(sha256((ROOT / "LICENSE").read_bytes()).hexdigest() ==
            "cfc7749b96f63bd31c3c42b5c471bf756814053e847c10f3eb003417bc523d30", "unexpected license text")
    require("Copyright 2026 Echo-Scorpion" in (ROOT / "NOTICE").read_text(encoding="utf-8"), "missing attribution")
    verify_names(manifest["files"] + ["README.md", "package.json"])
    require(not manifest.get("dependencies") and not manifest.get("optionalDependencies"), "runtime dependency")
    return manifest


def build(archive=False, full=False):
    if not NPM:
        raise SystemExit("npm is required for an offline pack/install check")
    with tempfile.TemporaryDirectory(prefix="fictional handoff install ") as temp:
        base = Path(temp)
        consumer = base / "fresh consumer"
        consumer.mkdir()
        env = {**os.environ, "npm_config_cache": str(base / "cache"), "npm_config_offline": "true",
               "npm_config_update_notifier": "false", "npm_config_logs_max": "0"}
        env.pop("NODE_PATH", None)

        def run(command, cwd=consumer):
            result = subprocess.run(command, cwd=cwd, env=env, capture_output=True, timeout=240)
            if result.returncode:
                sys.stderr.buffer.write(result.stderr[-1800:] or result.stdout[-1800:])
                raise ValueError(f"failed {Path(str(command[0])).name} {command[1]}")
            return result.stdout

        flags = ["--offline", "--no-fund", "--no-audit", "--ignore-scripts", "--no-update-notifier"]
        pack = [NPM, "pack", "--json", "--pack-destination", str(base), *flags]
        for args in (["--dry-run"], []):
            info, = json.loads(run(pack + args, ROOT))
            verify_names([entry["path"] for entry in info["files"]])
        file = base / info["filename"]
        require(file.parent == base and file.suffix == ".tgz", "unexpected archive name")
        manifest = inspect_archive(file)
        (consumer / "package.json").write_text('{"name":"fictional-consumer","private":true}', encoding="utf-8")
        run([NPM, "install", *flags, "--no-package-lock", "--no-save", str(file)])
        installed = consumer / "node_modules" / manifest["name"]
        for name in ALLOWED:
            require((installed / name).read_bytes() == (ROOT / name).read_bytes(), f"installed copy differs for {name}")
        for file_name in ("planner.mjs", "reconcile.py"):
            shutil.copyfile(installed / "callers" / file_name, consumer / file_name)
        sample = installed / "samples/history"
        cli = installed / "cli.mjs"
        javascript = json.loads(run([NODE, "planner.mjs", str(sample)]))
        python = json.loads(run([sys.executable, "-B", "reconcile.py", str(sample), str(cli)]))
        require(json.dumps(javascript, sort_keys=True) == json.dumps(python, sort_keys=True), "caller disagreement")
        require(javascript["status"] == "complete" and len(javascript["timeline"]) == 15, "unexpected history result")
        fixture = installed / "examples/02-same-price-swap"
        binary = consumer / "node_modules" / ".bin" / ("quote-check.cmd" if os.name == "nt" else "quote-check")
        actual = json.loads(run([str(binary), str(fixture)]))
        expected = json.loads((installed / "expected/02-same-price-swap.json").read_bytes())
        require(actual == expected, "installed quote-check command returned a different decision")
        if full:
            tests = sorted(name for name in ALLOWED if name.endswith(".test.mjs"))
            output = run([NODE, "--test", "--test-concurrency=1", "--test-reporter=tap", *tests], installed)
            require(b"# fail 0" in output and b"# pass 0" not in output, "archive tests did not pass")
            run([sys.executable, "-B", "verify.py", "--run", NODE, "cli.mjs"], installed)
            print("Installed suite and eight original CLI fixtures passed")
        print(f"Offline pack preview and archive match {len(ALLOWED)} allowed files, {file.stat().st_size} bytes")
        print(f"Two independent installed callers agree on every field, evidence {javascript['evidenceId']}")
        print(f"Archive SHA-256 {sha256(file.read_bytes()).hexdigest()}")
        if archive:
            destination = ROOT / "dist" / file.name
            destination.parent.mkdir(exist_ok=True)
            require(not destination.is_symlink() and destination.resolve().parent == ROOT / "dist", "unsafe destination")
            if destination.exists():
                require(destination.read_bytes() == file.read_bytes(), "a different archive already exists")
            else:
                shutil.copyfile(file, destination)
            print(f"Kept {destination.relative_to(ROOT).as_posix()}")


if __name__ == "__main__":
    build("--archive" in sys.argv, "--full" in sys.argv)
