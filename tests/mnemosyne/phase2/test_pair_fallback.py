import pair_reader as p


def test_preserve_control_and_disputed_unknown(monkeypatch):
    result = {"answer": "prior"}
    monkeypatch.setattr(p, "read_dispute", lambda *a, **kw: result)
    monkeypatch.setattr(p, "lexical", lambda *a: 1 / 0)
    monkeypatch.setattr(p, "frame", lambda *a: 1 / 0)
    assert p.read_fallback("pairagree", "Who? Where?", []) is result
    result["answer"] = None
    for q, text in [("Who? When in 2026?", ""), ("Who? Where?", "They withdrew the report.")]:
        assert p.read_fallback("pairagree", q, [{"text": text}]) is result


def test_consensus_requires_identical_ordered_support(monkeypatch):
    empty = {"answer": None}
    a = {"answer": "word", "bindings": [{"evidence": [1]}, {"evidence": [0]}]}
    b = dict(a, bindings=a["bindings"][::-1])
    monkeypatch.setattr(p, "read_dispute", lambda *a, **kw: empty)
    monkeypatch.setattr(p, "lexical", lambda *_: a)
    monkeypatch.setattr(p, "frame", lambda *_: b)
    assert p.read_fallback("pairlex", "Who? Where?", []) is a
    assert p.read_fallback("pairframe", "Who? Where?", []) is b
    assert p.read_fallback("pairagree", "Who? Where?", []) is empty
    b["bindings"].reverse()
    assert p.read_fallback("pairagree", "Who? Where?", []) is a
