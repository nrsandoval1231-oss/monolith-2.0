from evidence_polarity import conflicts

def check(claim, *following):
    lines = [{"text": s, "turn": 0, "date": "2026-09-02", "speaker": "user"} for s in (claim, *following)]
    result = {"answer": claim, "bindings": [{"text": claim, "evidence": [0]}]}
    return conflicts("What material?", lines, result)

def test_negative_citations():
    for claim in ("The bowl was not copper.", "The bowl never held copper.",
                  "The report of copper was mistaken.", "The copper report was incorrect.",
                  "It is false that the bowl was copper.", "The claim was withdrawn."):
        assert check(claim)
    assert not check("The bowl was copper.")
    assert not check("The bowl was not only copper but silver.")

def test_adjacent_corrections():
    claim = "The bowl was copper."
    for correction in ("That report was mistaken.", "It was incorrect.",
                       "The author explicitly denied that claim.",
                       "Correction: the bowl was silver."):
        assert check(claim, correction)
    assert not check(claim, "Correction: the bowl was copper.")
    assert not check(claim, "The report about zinc was mistaken.")
    assert not check(claim, "The vase was not silver.")
    assert not check(claim, "Correction: the vase was silver.")
    assert not check(claim, "That report was confirmed.")

def test_unparsed_and_nonadjacent():
    assert not conflicts("What?", [], {"answer": "unknown"})
    assert not check("The bowl was copper.", "The room was open.", "That report was mistaken.")
    assert not conflicts("What?", [{"text": "It was not copper."}],
                         {"answer": "other", "bindings": [{"text": "other", "evidence": [0]}]})
def test_pronominal_denial():
    assert check("The bowl was copper.", "It was not copper.")
    assert check("The bowl was copper.", "That is not true.")
    assert not check("The bowl was copper.", "It was not silver.")

def test_source_boundary_and_curly_negation():
    assert check("The bowl wasn\u2019t copper.")
    claim = "The bowl was copper."
    first = dict(text=claim, speaker="user", date="2026-09-02", turn=5)
    next_line = dict(first, text="That report was mistaken.")
    result = dict(answer=claim, bindings=[dict(text=claim, evidence=[0])])
    assert conflicts("What material?", [first, next_line], result)
    for changes in (dict(turn=6), dict(speaker="assistant"), dict(date="2026-09-03"), dict(turn=None)):
        assert not conflicts("What material?", [first, dict(next_line, **changes)], result)
    assert not conflicts("What material?", [dict(text=claim), dict(text=next_line["text"])], result)
