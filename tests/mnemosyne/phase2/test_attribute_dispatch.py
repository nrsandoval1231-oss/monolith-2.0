import attribute_reader as ar
import pytest


@pytest.mark.parametrize("ok", [True, False])
def test_frozen_answer_or_veto_cannot_be_replaced(monkeypatch, ok):
    control = dict(answer="Accepted", tokens=0, countTrace={}, evidence=[0])
    monkeypatch.setattr(ar, "verify_answer", lambda *args: control)
    monkeypatch.setattr(ar, "referenced", lambda *args: not ok)
    monkeypatch.setattr(ar, "competing", lambda *args: False)
    monkeypatch.setattr(ar, "align", lambda *args: 1 / 0)
    monkeypatch.setattr(ar, "slots", lambda *args: 1 / 0)
    for mode in ("attrslots", "attralign", "attragree"):
        assert ar.answer(mode, "Who? Where?", [])["answer"] == ("Accepted" if ok else None)


def test_distinct_evidence_blocks_agreement(monkeypatch):
    control = dict(answer=None, tokens=0, countTrace={}, evidence=[])
    monkeypatch.setattr(ar, "verify_answer", lambda *args: control)
    for name in ("referenced", "competing"):
        monkeypatch.setattr(ar, name, lambda *args: False)
    first = dict(answer="A; B", bindings=[dict(text="A", evidence=[0]), dict(text="B", evidence=[1])])
    other = dict(first, bindings=[first["bindings"][0], dict(text="B", evidence=[2])])
    monkeypatch.setattr(ar, "align", lambda *args: other)
    monkeypatch.setattr(ar, "slots", lambda *args: first)
    assert ar.answer("attragree", "Who? Where?", []) is control
    assert ar.answer("attralign", "Who? Where?", []) is other
    assert ar.answer("attrslots", "Who? Where?", []) is first
