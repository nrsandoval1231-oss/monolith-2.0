"""Integrity checks for the synthetic identity-state fixture."""
from collections import Counter
from datetime import date
import json
import subprocess
import sys
from pathlib import Path

from challenge_state import PAIRS, cases


def test_all_pairs_have_matched_conditions():
    rows = cases()
    kinds = Counter(r["kind"] for r in rows)
    assert len(rows) == len({r["id"] for r in rows}) == 28
    assert set(kinds.values()) == {len(PAIRS)}
    assert set(kinds) == {"valid", "denied", "retracted", "older_denial",
                          "unrelated", "hedged", "restored"}
    for r in rows:
        assert set(r) == {"id", "kind", "question", "lines", "active", "expected_citations"}
        assert r["active"] == (r["kind"] in {"valid", "older_denial", "unrelated", "restored"})
        assert bool(r["expected_citations"]) == r["active"]
        for i in r["expected_citations"]:
            assert 0 <= i < len(r["lines"])
        for line in r["lines"]:
            assert date.fromisoformat(line["date"])
            assert line["speaker"] in {"user", "assistant"}
        if r["active"]:
            assert len(r["expected_citations"]) == 3
            assert all(r["lines"][i]["speaker"] == "assistant"
                       for i in r["expected_citations"][-2:])


def test_matched_facts_and_out_of_order_dates():
    rows = cases()
    for name, _, _, _, _ in PAIRS:
        group = [r for r in rows if r["id"].startswith(name.casefold() + "-")]
        assert len({r["question"] for r in group}) == 1
        assert len({tuple(line["text"] for line in r["lines"][-2:]) for r in group}) == 1
        older = next(r for r in group if r["kind"] == "older_denial")
        assert older["lines"][0]["date"] > older["lines"][1]["date"]
        restored = next(r for r in group if r["kind"] == "restored")
        assert [x["date"] for x in restored["lines"][:3]] == sorted(
            x["date"] for x in restored["lines"][:3])


def test_cli_is_deterministic():
    script = Path(__file__).with_name("challenge_state.py")
    output = subprocess.check_output([sys.executable, str(script)], text=True)
    assert json.loads(output) == cases()
