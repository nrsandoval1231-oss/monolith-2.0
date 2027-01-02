import pytest

from reader import run


@pytest.mark.parametrize("mode,changed,checked", [
    ("interspan", True, False), ("intercheck", False, True), ("interboth", True, True)
])
def test_interventions_are_independent(monkeypatch, mode, changed, checked):
    queries = []

    def read(question, lines):
        queries.append(question)
        return dict(answer="A.", evidence=[0], tokens=0,
                    countTrace=dict(count=1, invalid=False, tokens=0))

    def veto(question, lines, proposal):
        assert question == queries[0] and proposal["answer"] == "A."
        return dict(proposal, answer=None, evidence=[]), "conflict"

    monkeypatch.setattr("interrogative.extract_requests", lambda q: "clean")
    monkeypatch.setattr("slot_align.read_align", read)
    monkeypatch.setattr("typed_verifier.verify_typed", veto)
    reply = run(mode, "raw", [{"text": "A."}])
    assert queries == ["clean" if changed else "raw"]
    assert bool(reply["answer"]) != checked
    trace = reply["countTrace"]
    assert trace["changed"] == changed and trace["proposed"] and trace["issued"] != checked
    assert trace["reason"] == ("conflict" if checked else "unchecked")
