import pytest

from calendar_projection import _project_sentence, read_calendar


def test_position_and_format_are_independent():
    source = "On May 12, 2021, Ada opened the gate."
    assert _project_sentence(source, False, False) == source
    assert _project_sentence(source, True, False) == "Ada opened the gate on May 12, 2021."
    assert _project_sentence(source, False, True) == "On 2021-05-12, Ada opened the gate."
    assert _project_sentence(source, True, True) == "Ada opened the gate on 2021-05-12."


def test_returns_original_sentences_and_line_indices():
    lines = [{"text": "Unrelated notes."},
             {"text": "On May 12, 2021, Ada opened the gate."},
             {"text": "On 2021-05-12, Birch counted the lanterns."}]
    result = read_calendar(
        "Who opened the gate on 2021-05-12? Who counted the lanterns on May 12, 2021?", lines)
    assert result["evidence"] == [1, 2]
    assert [b["text"] for b in result["bindings"]] == [lines[1]["text"], lines[2]["text"]]
    assert result["answer"] == lines[1]["text"] + "; " + lines[2]["text"]
    assert lines[1]["text"].startswith("On May")


def test_invalid_dates_are_rejected():
    lines = [{"text": "On February 30, 2021, Ada opened the gate."}]
    assert read_calendar("Who opened the gate?", lines)["answer"] is None
    with pytest.raises(ValueError):
        _project_sentence("On 2021-02-30, Ada opened the gate.", True, True)


def test_multiple_dates_preserved_and_conflicting_answers_rejected():
    source = "On May 12, 2021, Ada opened the gate on May 13, 2021."
    with pytest.raises(ValueError):
        _project_sentence(source, True, True)
    assert read_calendar("Who opened the gate?", [dict(text=source)])["answer"] is None
    lines = [{"text": "On May 12, 2021, Ada opened the gate."},
             {"text": "On May 12, 2021, Birch opened the gate."}]
    assert read_calendar("Who opened the gate on May 12, 2021?", lines)["answer"] is None


def test_day_month_year():
    assert _project_sentence("On 12 May 2021, Ada opened the gate.", True, True) == (
        "Ada opened the gate on 2021-05-12.")


def test_calendar_dispatch(monkeypatch):
    import reader
    import calendar_projection

    def record(question, lines, **kwargs):
        return {"answer": None, "evidence": [], "bindings": [], **kwargs}

    monkeypatch.setattr(calendar_projection, "read_calendar", record)
    for mode, pos, fmt in [("calposition", True, False), ("calformat", False, True), ("calboth", True, True)]:
        assert reader.run(mode, "?", []) == {"answer": None, "evidence": [], "position": pos, "format_date": fmt}
