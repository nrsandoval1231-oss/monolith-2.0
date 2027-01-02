"""Dispatch tests distinguish readers even when all abstain."""
import pytest

from reader import run


@pytest.mark.parametrize("mode,expected", [
    ("turnedge", ["edges"]), ("turndisc", ["discourse"]),
    ("idedges", ["edges"]), ("edgeproof", ["edges", "old"]),
    ("edgeclause", ["edges", "clauses"]), ("discourse", ["discourse"]),
    ("refread", ["reference"]), ("refguard", ["discourse", "guard"]),
    ("refboth", ["reference", "guard"]),
    ("discproof", ["discourse", "clauses"]),
])
def test_clause_dispatch(monkeypatch, mode, expected):
    calls = []
    def trace(name):
        def call(*args):
            calls.append(name)
            return {"answer": None, "evidence": [], "tokens": 0}
        return call
    monkeypatch.setattr("edge_history.read_edges", trace("edges"))
    monkeypatch.setattr("discourse_reader.read_discourse", trace("discourse"))
    monkeypatch.setattr("proof_veto.validate_proof", trace("old"))
    monkeypatch.setattr("clause_verifier.validate_clauses", trace("clauses"))
    monkeypatch.setattr("reference_reader.read_reference", trace("reference"))
    monkeypatch.setattr("reference_guard.validate_reference", trace("guard"))
    run(mode, "Who?", [])
    assert calls == expected
