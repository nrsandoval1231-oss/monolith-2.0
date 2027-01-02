"""Separate exact source selections and question-only diagnostics."""
import json
from pathlib import Path
import sys

from bound_controls import main
from count_reader import predict_count


def questions():
    cases = json.loads((Path(__file__).resolve().parents[1] / "count_controls.json").read_bytes())
    assert len(cases) == len({case["question"] for case in cases}) == 40
    assert all(type(case["pair"]) is bool for case in cases)
    assert sum(case["pair"] for case in cases) == 20
    for case in cases:
        for mode in ("countsyntax", "countmodel"):
            output = predict_count(mode, case["question"])
            print(json.dumps(dict(case=case, mode=mode, output=output)), flush=True)


if __name__ == "__main__":
    if sys.argv[1:] == ["--questions"]:
        questions()
    else:
        main(("rolebind", "countsyntax", "countmodel"))
