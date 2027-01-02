import measure_guard


def lines(*texts):
    return [{"text": t, "speaker": "Recorder", "date": "2025-01-15"} for t in texts]


def fake_reply(text, index=0):
    return {"answer": text, "evidence": [index],
            "bindings": [{"text": text, "evidence": [index]}], "tokens": 0,
            "countTrace": {"count": 1, "tokens": 0, "invalid": False}}


def test_keeps_literal_claim_and_unrelated_updates(monkeypatch):
    text = "Cedar budget was 42 on May 13, 2024."
    proposal = fake_reply(text)
    monkeypatch.setattr(measure_guard, "read_calendar", lambda q, ls: proposal)
    source = lines(text, "Birch budget was withdrawn.", "Cedar capacity was uncertain.")
    assert measure_guard.read_guard("What was Cedar's budget?", source) == proposal


def test_later_local_anaphora_vetoes(monkeypatch):
    text = "Cedar budget was 42 on May 13, 2024."
    proposal = fake_reply(text)
    monkeypatch.setattr(measure_guard, "read_calendar", lambda q, ls: proposal)
    for followup in ("This claim was conditional.", "It was later withdrawn.",
                     "That figure was superseded.", "The previous statement was false."):
        source = lines(text + " " + followup)
        reply = measure_guard.read_guard("What was Cedar's budget?", source)
        assert reply["answer"] is None and "bindings" not in reply
        assert reply["countTrace"] == proposal["countTrace"]


def test_explicit_cross_record_qualification(monkeypatch):
    text = "Cedar budget was 42 on May 13, 2024."
    monkeypatch.setattr(measure_guard, "read_calendar", lambda q, ls: fake_reply(text))
    for source in ("Cedar budget was withdrawn.", "If approved, Cedar budget might change."):
        assert measure_guard.read_guard("What was Cedar's budget?", lines(text, source))["answer"] is None


def test_leading_conditional_and_fabricated_citations(monkeypatch):
    text = "If approved, Cedar budget was 42."
    monkeypatch.setattr(measure_guard, "read_calendar", lambda q, ls: fake_reply(text))
    assert measure_guard.read_guard("What was Cedar's budget?", lines(text))["answer"] is None
    text = "Cedar budget was 42."
    monkeypatch.setattr(measure_guard, "read_calendar", lambda q, ls: fake_reply(text))
    assert measure_guard.read_guard("What was Cedar's budget?", lines("Birch budget was 42."))["answer"] is None


def test_unrelated_anaphora_does_not_attach(monkeypatch):
    text = "Cedar budget was 42."
    proposal = fake_reply(text)
    monkeypatch.setattr(measure_guard, "read_calendar", lambda q, ls: proposal)
    source = lines(text + " Birch capacity was 80. This figure was withdrawn.")
    assert measure_guard.read_guard("What was Cedar's budget?", source) == proposal


def test_no_proposal_unchanged(monkeypatch):
    empty = {"answer": None, "evidence": [], "tokens": 0,
             "countTrace": {"count": 1, "tokens": 0, "invalid": False}}
    monkeypatch.setattr(measure_guard, "read_calendar", lambda q, ls: empty)
    assert measure_guard.read_guard("When?", []) == empty
