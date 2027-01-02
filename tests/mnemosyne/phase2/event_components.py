"""Test each question independently with all turns, outside the application."""
import json
import re
import sys
from pathlib import Path

from reader import run


def evaluate(cases):
    for case in cases:
        question = case["question"]
        parts = re.split(r"(?<=\?)\s+", question.strip())
        if len(parts) != 2 or not all(q.endswith("?") for q in parts):
            raise ValueError("Expected two explicit questions")
        lines = [dict(text=t["content"], speaker=t["role"], date=s["capturedAt"][:10])
                 for s in case["history"] for t in s["turns"]]
        for mode in ("interspan", "eventframe", "answergap", "eventagree"):
            yield dict(id=case["id"], mode=mode, parts=parts, joint=run(mode, question, lines),
                       separate=[run(mode, part, lines) for part in parts])


if __name__ == "__main__":
    print(json.dumps(list(evaluate(json.loads(Path(sys.argv[1]).read_bytes()))), sort_keys=True))
