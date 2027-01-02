"""Reader-only controls. Use only exposed development receipts, never application accuracy."""
from hashlib import sha256
import json
import os
from pathlib import Path
import sys
from tempfile import TemporaryDirectory
from unittest.mock import patch

from reader import run
from request_frames import split_requests


def key(case):
    payload = {k: case[k] for k in ("question", "lines")}
    return sha256(json.dumps(payload, ensure_ascii=False, separators=(",", ":")).encode()).hexdigest()


def controls(singles, questions, extra=False, scope=False, timed=False):
    cases = {}
    for row in singles:
        case = row["case"]
        cases.setdefault(key(case), {})[row["mode"]] = row
    if len(cases) != 16 or len(singles) != 48 or len(questions) != 80:
        raise ValueError("Unexpected development control cohort")
    results = {}
    for conditional in (False, True):
        cache = {}
        for k, group in cases.items():
            primary, secondary = (group[name]["response"] for name in ("rolebind", "countmodel"))
            cache[k] = dict(primary=[primary["answer"]])
            if conditional:
                cache[k]["count"] = secondary["countTrace"]["count"]
            else:
                cache[k]["secondary"] = [secondary["answer"]]
        modes = ("condraw", "condsplit", "condcount") if conditional else ("cacheraw", "cachevote", "cachecheck")
        if extra and conditional:
            modes += ('condrule', 'condlearn')
        if scope and conditional:
            modes += ('scopeyear', 'scopeorder')
        if timed and conditional:
            modes += ('timeverify', 'timealign')
        with TemporaryDirectory() as temp:
            path = Path(temp) / "controls.json"
            raw = json.dumps(cache).encode()
            path.write_bytes(raw)
            with patch.dict(os.environ, MNEMOSYNE_FINAL_CACHE=str(path),
                            MNEMOSYNE_FINAL_SHA256=sha256(raw).hexdigest()):
                for mode in modes:
                    results[mode] = [run(mode, c["question"], c["lines"]) for c in
                                     (g["rolebind"]["case"] for g in cases.values())]
    results["split"] = [len(split_requests(row["case"]["question"]))
                        for row in questions if row["mode"] == "countmodel"]
    return results


if __name__ == "__main__":
    def rows(p):
        return list(map(json.loads, Path(p).read_bytes().splitlines()))
    print(json.dumps(controls(rows(sys.argv[1]), rows(sys.argv[2])), sort_keys=True))
