"""Run bounded Athena development searches. Sealed control stays external."""
import argparse
import hashlib
import json
import subprocess
import sys
from pathlib import Path

from generate import cases

ROOT = Path(__file__).resolve().parent
LOCAL = ROOT / ".local"
MODES = ["baseline", "symbolic", "statistical", "neural", "hybrid"]


def identity():
    return hashlib.sha256(b"".join((ROOT / name).read_bytes().replace(b"\r\n", b"\n")
                                   for name in ("reader.py", "score.py", "generate.py", "study.py"))).hexdigest()


def prepare(seed, count):
    revision = identity()
    folder = LOCAL / f"{revision[:12]}-{seed}-{count}"
    folder.mkdir(parents=True, exist_ok=True)
    relative = folder.relative_to(ROOT).as_posix()
    manifest = {
        "schema": "athena.system.v1", "system": "mnemosyne",
        "settings": {
            "reader": {"type": "choice", "values": MODES, "default": "baseline"},
            "order_weight": {"type": "integer", "low": 0, "high": 12, "default": 12}},
        "score_command": ["python", "score.py"], "adapter_version": revision,
        "tuning_cases": relative + "/cases.json", "sealed_cases_env": "MNEMOSYNE_EXTERNAL_ONLY",
        "ledger": ".local/proof.json", "champion": ".local/champion.json",
        "guardrails": {k: {"max_increase": 0.0} for k in ("unsupported", "incomplete", "false_abstain")},
        "limits": {"rounds": 3, "candidates_per_round": 6, "measurements": 3000,
                   "parallel": 2, "timeout_seconds": 30},
        "proof": {"repeats": 2, "min_gain": 0.01, "alpha": 0.05,
                  "max_proofs": 1, "min_headroom": 12}}
    for path, data in [(folder / "cases.json", {"schema": "athena.cases.v1", "cases": cases(seed, count)}),
                       (ROOT / f".local-{folder.name}.json", manifest)]:
        content = json.dumps(data, indent=2) + "\n"
        if path.exists() and path.read_text() != content:
            raise RuntimeError("Changed input, start a new study")
        path.write_text(content)
    return folder, path


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--seed", type=int, default=4101)
    parser.add_argument("--count", type=int, default=48)
    args = parser.parse_args()
    folder, manifest = prepare(args.seed, args.count)
    subprocess.run([sys.executable, "-m", "athena", "loop", "tune", "--manifest", str(manifest),
                    "--ledger", str(folder / "ledger.json"), "--output", str(folder / "report.json")],
                   cwd=ROOT, check=True)
    if identity() != json.loads(manifest.read_text())["adapter_version"]:
        raise RuntimeError("Source changed during study. Retire this run.")
    print(folder.name)
