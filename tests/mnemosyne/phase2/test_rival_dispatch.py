import pytest
import reader
import rival_reader as rr


@pytest.mark.parametrize("scope,check", [(True, True), (True, False), (False, True), (False, False)])
def test_rival_dispatch(monkeypatch, scope, check):
    trace = dict(count=2, tokens=0, invalid=False)
    def answer(mode, q, lines):
        assert mode == "verblex"
        return dict(answer="First. Second.", bindings=[{"text": "First.", "evidence": [0]},
                    {"text": "Second.", "evidence": [1]}], evidence=[0, 1], tokens=0, countTrace=trace)
    monkeypatch.setattr(rr, "read_fallback", answer)
    monkeypatch.setattr(rr, "referenced", lambda *_: not scope)
    monkeypatch.setattr(rr, "competing", lambda *_: not check)
    for mode, ok in [("rivalanchor", scope), ("rivalvalue", check), ("rivalboth", scope and check)]:
        result = reader.run(mode, "Who? Where?", [])
        assert bool(result["answer"]) == ok
        assert result["countTrace"] == trace
        assert bool(result.get("bindings")) == ok
        assert result["evidence"] == ([0, 1] if ok else [])
