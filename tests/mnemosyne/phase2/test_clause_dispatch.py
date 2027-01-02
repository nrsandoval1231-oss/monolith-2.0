"""Dispatch tests distinguish readers even when all abstain."""
import pytest

from reader import run


@pytest.mark.parametrize("mode,expected", [
    ("turnedge", ["edges"]), ("turndisc", ["discourse"]),
    ("idedges", ["edges"]), ("edgeproof", ["edges", "old"]),
    ("edgeclause", ["edges", "clauses"]), ("discourse", ["discourse"]),
    ("refread", ["reference"]), ("refguard", ["discourse", "guard"]),
    ("refboth", ["reference", "guard"]),
    ("slotmatch", ["match"]), ("slotalign", ["align"]),
    ("slotmerge", ["match", "align"]),
    ("prefnorm", ["normalize", "align"]), ("prefguard", ["align", "validate"]),
    ("prefboth", ["normalize", "align", "validate"]),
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
    monkeypatch.setattr("slot_match.read_match", trace("match"))
    monkeypatch.setattr("slot_align.read_align", trace("align"))
    monkeypatch.setattr("request_context.normalize_requests", trace("normalize"))
    monkeypatch.setattr("assignment_guard.guard_assignment", trace("validate"))
    run(mode, "Who?", [])
    assert calls == expected


@pytest.mark.parametrize("mode", ["slotmatch", "slotalign", "slotmerge"])
def test_assignment_empty_has_no_writer_bindings(mode):
    reply = run(mode, "Who repaired the roof? Where was it?", [])
    assert reply["answer"] is None and not reply["evidence"] and "bindings" not in reply


def test_conflicting_assignments_abstain(monkeypatch):
    def reply(source):
        return dict(answer="Source.", evidence=[source], tokens=0,
                    countTrace=dict(count=1, tokens=0, invalid=False))
    monkeypatch.setattr("slot_match.read_match", lambda *args: reply(0))
    monkeypatch.setattr("slot_align.read_align", lambda *args: reply(1))
    assert run("slotmerge", "Which?", [])["answer"] is None
