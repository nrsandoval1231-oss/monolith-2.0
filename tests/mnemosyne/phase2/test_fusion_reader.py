import fusion_reader as fusion


def selected(lines, i=0):
    return {"answer": lines[i]["text"], "evidence": [i], "tokens": 0}


def fallback(monkeypatch, lines):
    monkeypatch.setattr(fusion, "read_measure", lambda q, s: {
        "answer": None, "evidence": [], "tokens": 0})
    monkeypatch.setattr(fusion, "read_control", lambda q, s: selected(lines))


def test_primary_is_preferred(monkeypatch):
    lines = [{"text": "The survey recorded 12 gates."}]
    monkeypatch.setattr(fusion, "read_measure", lambda q, s: selected(s))
    monkeypatch.setattr(fusion, "read_control", lambda q, s: (_ for _ in ()).throw(AssertionError()))
    out = fusion.read_fusion("How many gates did the survey record?", lines, guard=True)
    assert out["answer"] == lines[0]["text"]
    assert out["bindings"][0]["evidence"] == [0]
    assert out["countTrace"]["count"] == 1


def test_guarded_fallback_validates_direction_and_date(monkeypatch):
    lines = [{"text": "Ada opened the gate in 2021."}]
    fallback(monkeypatch, lines)
    assert fusion.read_fusion("Who opened the gate in 2021?", lines, guard=True)["evidence"] == [0]
    assert fusion.read_fusion("Who opened the gate in 2022?", lines, guard=True)["answer"] is None
    assert fusion.read_fusion("Who did the gate open in 2021?", lines, guard=True)["answer"] is None


def test_guarded_fallback_rejects_negation_and_wrong_quantity(monkeypatch):
    lines = [{"text": "The survey did not count 12 gates."}]
    fallback(monkeypatch, lines)
    assert fusion.read_fusion("How many gates did the survey count?", lines, guard=True)["answer"] is None
    lines = [{"text": "The survey counted 12 gates."}]
    fallback(monkeypatch, lines)
    assert fusion.read_fusion("How many gates did the survey estimate?", lines, guard=True)["answer"] is None


def test_guard_checks_primary_for_later_withdrawal(monkeypatch):
    lines = [{"text": "Ada opened the gate."}, {"text": "This claim was withdrawn."}]
    monkeypatch.setattr(fusion, "read_measure", lambda q, s: selected(s))
    assert fusion.read_fusion("Who opened the gate?", lines)["answer"]
    assert fusion.read_fusion("Who opened the gate?", lines, guard=True)["answer"] is None


def test_historical_scheduling_is_not_cancelled_by_possible_change(monkeypatch):
    lines = [{"text": "Ada scheduled the opening."}, {"text": "This schedule may change."}]
    monkeypatch.setattr(fusion, "read_measure", lambda q, s: selected(s))
    assert fusion.read_fusion("Who scheduled the opening?", lines, guard=True)["evidence"] == [0]
