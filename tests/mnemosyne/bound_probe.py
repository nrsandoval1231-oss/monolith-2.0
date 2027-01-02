"""Isolate mistaken rejection of a supplied correct source. No inference or scoring credit."""
from collections import Counter
import hashlib
import json
from pathlib import Path
import sys

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE / "phase2"))
from bound_reader import read_bound


def probe(modes=("yearcheck", "bound")):
    raw = (HERE / "bound_positive.json").read_bytes()
    cases = json.loads(raw)
    assert len({c["question"] for c in cases}) == len(cases) == 24
    assert Counter(c["kind"] for c in cases) == {
        "reported-year": 6, "range": 6, "named-answer": 6, "shared-context": 6}
    # Separate engineering counterexample. Never count this as an independent trial.
    cases.append(dict(question="Who owns Atlas?", kind="critic-copula", expectedIndex=1,
                      lines=[dict(text=text, date="2026-01-01", speaker="user")
                             for text in ("Atlas is the project under discussion.", "Mira is its owner.")]))
    rows = []
    for n, case in enumerate(cases):
        index = case["expectedIndex"]
        lines = case["lines"]
        assert type(index) is int and 0 <= index < len(lines)

        def supplied(question, delivered):
            assert question == case["question"] and delivered == lines
            return {"count": 1, "slots": [{"status": "supported", "id": index}], "tokens": 0}

        for mode in modes:
            if mode == "rolebind":
                from rolebind_reader import read_rolebind
                result = read_rolebind(case["question"], lines, supplied)
            else:
                result = read_bound(mode, case["question"], lines, supplied)
            assert result["tokens"] == 0 and not result.get("invalid")
            retained = result["answer"] is not None
            assert result["evidence"] == ([index] if retained else [])
            if retained:
                assert result["answer"] == lines[index]["text"]
            rows.append(dict(n=n, mode=mode, kind=case["kind"], retained=retained))
    return dict(fixture=hashlib.sha256(raw.replace(b'\r\n', b'\n')).hexdigest(), rows=rows, inference_calls=0)


if __name__ == "__main__":
    modes = ("bound", "rolebind") if sys.argv[1:] == ["--rolebind"] else ("yearcheck", "bound")
    print(json.dumps(probe(modes), sort_keys=True))
