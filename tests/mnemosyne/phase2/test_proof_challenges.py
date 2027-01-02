"""Check challenge construction without assuming the verifier succeeds."""
from collections import Counter
from copy import deepcopy
import json
from pathlib import Path
import subprocess
import sys

from proof_challenges import PAIRS, cases, run


def test_matched_proposals_and_independent_truth():
    rows = cases()
    assert len(rows) == len({r["id"] for r in rows}) == 24
    assert set(Counter(r["kind"] for r in rows).values()) == {len(PAIRS)}
    for row in rows:
        assert row["active"] == (row["kind"] in ("unconditional", "unrelated_condition"))
        proposal = row["proposal"]
        assert proposal["evidence"] == [0, 1, 2]
        assert [b["evidence"] for b in proposal["bindings"]] == [[0, 1], [0, 2]]
        assert [b["text"] for b in proposal["bindings"]] == [
            line["text"] for line in row["lines"][1:]]
        assert proposal["answer"] == "; ".join(b["text"] for b in proposal["bindings"])


def test_results_preserve_the_supplied_input():
    expected = cases()
    original = deepcopy(expected)
    results = run()
    assert expected == original == cases()
    assert [{k: v for k, v in r.items() if k != "result"} for r in results] == expected
    assert all("countTrace" in r["result"] for r in results)


def test_cli_serializes_all_records():
    path = Path(__file__).with_name("proof_challenges.py")
    records = json.loads(subprocess.check_output([sys.executable, str(path)], text=True))
    assert records == run()
