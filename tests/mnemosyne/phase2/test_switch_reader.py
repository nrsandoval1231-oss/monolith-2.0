import switch_reader as reader


def result(lines):
    return {"answer": lines[0]["text"], "evidence": [0], "tokens": 0}


def test_routes_count_and_control_without_model(monkeypatch):
    calls = []
    def count(q, lines):
        calls.append("count")
        return result(lines)
    def control(q, lines):
        calls.append("control")
        return result(lines)
    monkeypatch.setattr(reader, "read_measure", count)
    monkeypatch.setattr(reader, "_control", control)
    lines = [{"text": "Ada opened the gate."}]
    a = reader.read_switch("Who opened the gate?", lines)
    b = reader.read_switch("How many gates did Ada record?", lines)
    assert calls == ["control", "count"]
    assert a["bindings"] == [{"text": lines[0]["text"], "evidence": [0]}]
    assert b["countTrace"] == {"count": 1, "tokens": 0, "invalid": False}


def test_later_conditional_or_withdrawn_reference_vetoes(monkeypatch):
    monkeypatch.setattr(reader, "_control", lambda q, lines: result(lines))
    for later in ("This claim was withdrawn.", "This statement is conditional."):
        lines = [{"text": "Ada opened the gate."}, {"text": later}]
        assert reader.read_switch("Who opened the gate?", lines)["answer"]
        assert reader.read_switch("Who opened the gate?", lines, verify=True)["answer"] is None


def test_forecast_cannot_establish_completed_event(monkeypatch):
    monkeypatch.setattr(reader, "_control", lambda q, lines: result(lines))
    lines = [{"text": "The gate was scheduled to open on Monday."}]
    assert reader.read_switch("When did the gate open?", lines, verify=True)["answer"] is None


def test_completed_scheduling_survives_possible_change(monkeypatch):
    monkeypatch.setattr(reader, "_control", lambda q, lines: result(lines))
    lines = [{"text": "Ada scheduled the opening for Monday."},
             {"text": "This schedule may change."}]
    out = reader.read_switch("Who scheduled the opening?", lines, verify=True)
    assert out["answer"] == lines[0]["text"]
    assert out["evidence"] == [0]


def test_unrelated_later_claim_does_not_veto(monkeypatch):
    monkeypatch.setattr(reader, "_control", lambda q, lines: result(lines))
    lines = [{"text": "Ada opened the gate."},
             {"text": "Birch withdrew a different report."}]
    assert reader.read_switch("Who opened the gate?", lines, verify=True)["answer"]


def test_abstention_is_preserved(monkeypatch):
    monkeypatch.setattr(reader, "_control", lambda q, lines: {
        "answer": None, "evidence": [], "tokens": 0})
    out = reader.read_switch("Who opened the gate?", [], verify=True)
    assert out["answer"] is None
    assert out["evidence"] == []
    assert out["countTrace"]["count"] == 1
