"""Preflight, generate, validate, then promote. Exits nonzero and writes status.json on any failure."""

import argparse
import json
import subprocess
import sys
from pathlib import Path

import build_universe
import muv
import preflight
import validate

HERE = Path(__file__).resolve().parent
GRACE_SECONDS = 30
FIELDS = ("placement_sha256", "topology_sha256", "houdini_version", "licence", "generation_ms", "reason")


class Failure(RuntimeError):
    def __init__(self, name, reason):
        super().__init__(reason)
        self.name = name


def hython_command(hython):
    return [hython]


def generate(hython, topology, out_dir, seed, scale, timeout):
    command = [*hython_command(hython), str(HERE / "build_universe.py"), str(topology),
               "--out", str(out_dir), "--timeout", str(timeout)]
    if seed is not None:
        command += ["--seed", str(seed)]
    if scale is not None:
        command += ["--scale", str(scale)]
    try:
        result = subprocess.run(
            command, stdin=subprocess.DEVNULL, capture_output=True, text=True,
            errors="replace", timeout=timeout + GRACE_SECONDS, **preflight.background_flags(),
        )
    except subprocess.TimeoutExpired:
        raise Failure("timeout", f"hython exceeded {timeout:g}s") from None
    if result.returncode:
        name = "timeout" if result.returncode == 124 else "hython_error"
        raise Failure(name, f"hython exit {result.returncode}: {result.stderr.strip()[-2000:]}")


def run_one(report, topology, out_dir, args):
    try:
        validate.load_topology(topology)
    except (OSError, muv.MuvError, validate.ValidationError) as error:
        raise Failure("invalid_topology", str(error)) from None
    paths = build_universe.outputs(out_dir, topology.stem)
    try:
        for path in paths.values():
            preflight.ensure_output_allowed(path, report["licence"])
    except preflight.OutputRefused as error:
        raise Failure("output_refused", str(error)) from None
    generate(report["hython"], topology, out_dir, args.seed, args.scale, args.timeout)
    if not paths["pending"].is_file() or not paths["timing"].is_file():
        raise Failure("no_output", "hython reported success but wrote no placement or timing")
    checked = validate.validate(
        topology, paths["pending"],
        expected_version=report["version"], expected_licence=report["licence"],
    )
    if not checked["ok"]:
        raise Failure("validation_failed", "; ".join(checked["failures"]))
    seconds = json.loads(paths["timing"].read_text(encoding="utf-8"))["generation_seconds"]
    paths["pending"].replace(paths["placement"])
    # Describe the bytes that are actually there now, not what was validated a moment ago.
    digest = validate.sha256(paths["placement"])
    if digest != checked["sha256"]:
        raise Failure("validation_failed", "placement changed after validation")
    meta, _ = muv.read(paths["placement"])
    return {
        "placement_sha256": digest,
        "topology_sha256": validate.sha256(topology),
        "houdini_version": meta["houdini_version"],
        "licence": meta["licence"],
        "generation_ms": seconds * 1000,
    }


def entry(status, **fields):
    return {"status": status, **dict.fromkeys(FIELDS), **fields}


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("topologies", nargs="+")
    parser.add_argument("--out", default=str(build_universe.DEFAULT_OUT))
    parser.add_argument("--seed", type=int)
    parser.add_argument("--scale", type=int)
    parser.add_argument("--timeout", type=float, default=1800.0, help="seconds per topology")
    args = parser.parse_args(argv)
    out_dir = Path(args.out).resolve()
    topologies = [Path(t).resolve() for t in args.topologies]
    if len({t.stem for t in topologies}) != len(topologies):
        parser.error("topology file names must be distinct")
    out_dir.mkdir(parents=True, exist_ok=True)
    status_path = out_dir / "status.json"
    # Clear every claim before anything can fail or be interrupted.
    status_path.unlink(missing_ok=True)
    for topology in topologies:
        build_universe.discard(out_dir, topology.stem)

    report = preflight.preflight()
    entries = {}
    for topology in topologies:
        if report["status"] != "ok":
            entries[topology.stem] = entry(report["status"], reason=report.get("message"))
            continue
        done = False
        try:
            entries[topology.stem] = entry("ok", **run_one(report, topology, out_dir, args))
            done = True
        except Failure as error:
            entries[topology.stem] = entry(error.name, reason=str(error))
        except Exception as error:
            entries[topology.stem] = entry("internal_error", reason=f"{type(error).__name__}: {error}")
        finally:
            if not done:
                build_universe.discard(out_dir, topology.stem)

    if report["status"] != "ok":
        overall = report["status"]
    else:
        overall = "ok" if all(e["status"] == "ok" for e in entries.values()) else "generation_failed"
    temporary = out_dir / "status.json.tmp"
    temporary.write_text(json.dumps({"status": overall, "topologies": entries}, indent=2), encoding="utf-8")
    temporary.replace(status_path)
    if overall == "ok":
        print(f"ok: {len(entries)} placement(s) in {out_dir}")
        return 0
    reasons = dict.fromkeys(e["reason"] for e in entries.values() if e["status"] != "ok")
    print(f"FAILED ({overall}): {'; '.join(map(str, reasons))}", file=sys.stderr)
    return 2 if report["status"] != "ok" else 1


if __name__ == "__main__":
    sys.exit(main())
