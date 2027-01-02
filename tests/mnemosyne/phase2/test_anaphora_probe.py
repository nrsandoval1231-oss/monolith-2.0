"""Verify matched anaphora probes independently of reader availability."""
from collections import Counter
from copy import deepcopy

from anaphora_probe import PAIRS, cases
from clause_verifier import validate_clauses


def test_probe_shapes_and_matched_facts():
    rows = cases()
    assert len(rows) == len({r["id"] for r in rows}) == 24
    assert set(Counter(r["kind"] for r in rows).values()) == {len(PAIRS)}
    for start in range(0, len(rows), 6):
        group = rows[start:start + 6]
        assert len({r["question"] for r in group}) == 1
        assert all(r["lines"][1:] == group[0]["lines"][1:] for r in group)
        assert {r["kind"] for r in group if r["active"]} == {"valid", "unrelated", "reaffirmed"}
        for row in group:
            assert row["proposal"]["evidence"] == [0, 1, 2]
            assert [b["evidence"] for b in row["proposal"]["bindings"]] == [[0, 1], [0, 2]]
            assert [b["text"] for b in row["proposal"]["bindings"]] == [
                line["text"] for line in row["lines"][1:]]


def test_supplied_verifier_preserves_inputs_and_trace():
    for row in cases():
        before = deepcopy(row)
        result = validate_clauses(row["question"], row["lines"], row["proposal"])
        assert row == before
        assert result["countTrace"] == row["proposal"]["countTrace"]
        if result["answer"]:
            assert result == row["proposal"]
