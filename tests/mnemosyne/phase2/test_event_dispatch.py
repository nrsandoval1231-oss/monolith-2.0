import pytest

from reader import run


@pytest.mark.parametrize("mode,expected", [
    ("eventframe", ["event"]), ("answergap", ["gap"]), ("eventagree", ["event", "gap"])
])
def test_independent_event_routes(monkeypatch, mode, expected):
    calls = []

    def result(name):
        def read(*args):
            calls.append(name)
            return dict(answer="Evidence.", evidence=[0], tokens=0,
                        countTrace=dict(count=1, tokens=0, invalid=False))
        return read

    monkeypatch.setattr("event_slots.read_events", result("event"))
    monkeypatch.setattr("answer_gap.read_gap", result("gap"))
    assert run(mode, "Question?", [])["answer"] == "Evidence."
    assert calls == expected


@pytest.mark.parametrize("other", [None, "Other."])
def test_event_agreement_does_not_override_rejection(monkeypatch, other):
    def result(value):
        return dict(answer=value, evidence=[0] if value else [], tokens=0,
                    countTrace=dict(count=1, tokens=0, invalid=False))

    monkeypatch.setattr("event_slots.read_events", lambda *args: result("Fact."))
    monkeypatch.setattr("answer_gap.read_gap", lambda *args: result(other))
    reply = run("eventagree", "Question?", [])
    assert not reply["answer"] and reply["evidence"] == []
