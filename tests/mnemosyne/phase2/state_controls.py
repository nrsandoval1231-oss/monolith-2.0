"""Isolate retrieval order with all development turns visible to each reader."""
import json
import sys
from pathlib import Path

from reader import run


def checks(cases, modes):
    for case in cases:
        lines = sorted(((s, t, dict(date=session["capturedAt"][:10], speaker=turn["role"],
                                    text=turn["content"]))
                        for s, session in enumerate(case["history"])
                        for t, turn in enumerate(session["turns"])), key=lambda v: v[2]["date"])
        for order, entries in (("chronological", lines), ("reversed", lines[::-1])):
            for mode in modes:
                reply = run(mode, case["question"], [dict(e[2]) for e in entries])
                yield dict(id=case["id"], mode=mode, order=order, reply=reply,
                           origins=[[s, t] for s, t, _ in entries])


if __name__ == "__main__":
    print(json.dumps(list(checks(json.loads(Path(sys.argv[1]).read_bytes()), sys.argv[2:])),
                     sort_keys=True))
