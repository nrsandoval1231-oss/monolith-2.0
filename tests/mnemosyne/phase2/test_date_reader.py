import pytest

from date_reader import read_date


def lines(*texts):
    return [{"text": t, "date": "", "speaker": ""} for t in texts]


def deps(parts, scores):
    return dict(requests_fn=lambda q: parts,
                affinity_fn=lambda p, c: scores.get((p, c), 0.0),
                conflicts_fn=lambda p, c: False,
                event_years_fn=lambda c: set())


def test_global_assignment_beats_greedy():
    a, b = "Cedar opened north.", "Cedar opened south."
    parts = ["Where did Cedar open?", "Who opened Cedar?"]
    scores = {(parts[0], a): .90, (parts[0], b): .75,
              (parts[1], a): .88, (parts[1], b): .51}
    result = read_date("dateblind", "question", lines(a, b), **deps(parts, scores))
    assert result["answer"] == b + "; " + a
    assert result["evidence"] == [0, 1]
    assert result["countTrace"] == {"count": 2, "tokens": 0, "invalid": False}


def test_tied_assignments_abstain():
    a, b = "Cedar opened north.", "Cedar opened south."
    parts = ["Where did Cedar open?", "Who opened Cedar?"]
    scores = {(p, c): .8 for p in parts for c in (a, b)}
    assert read_date("dateblind", "question", lines(a, b), **deps(parts, scores))["answer"] is None


def test_dateaware_requires_event_year_and_rejects_conflicts():
    a, b = "Cedar opened in 2020.", "Cedar opened in 2021."
    part = "When did Cedar open in 2021?"
    config = deps([part], {(part, a): .95, (part, b): .8})
    config["event_years_fn"] = lambda c: {"2020"} if c == a else {"2021"}
    assert read_date("dateblind", part, lines(a, b), **config)["answer"] == a
    assert read_date("dateaware", part, lines(a, b), **config)["answer"] == b
    config["conflicts_fn"] = lambda p, c: c == b
    assert read_date("dateaware", part, lines(a, b), **config)["answer"] is None


def test_shared_subject_required_even_with_high_affinity():
    parts = ["Where did Cedar open?", "Who opened Cedar?"]
    a, b = "Cedar opened north.", "Maple opened south."
    scores = {(p, c): .9 for p in parts for c in (a, b)}
    assert read_date("dateblind", "question", lines(a, b), **deps(parts, scores))["answer"] is None


def test_literal_clauses_and_duplicate_lines():
    a, b = "Cedar opened north", "Cedar closed south."
    parts = ["Where did Cedar open?", "Where did Cedar close?"]
    scores = {(parts[0], a): .9, (parts[1], b): .9}
    result = read_date("dateblind", "question", lines(a + "; " + b, a), **deps(parts, scores))
    assert result["bindings"] == [{"text": a, "evidence": [0]}, {"text": b, "evidence": [0]}]
    assert result["evidence"] == [0]


def test_single_ambiguity_and_mode_validation():
    part = "Who opened Cedar?"
    a, b = "Nora opened Cedar.", "Mira opened Cedar."
    assert read_date("dateblind", part, lines(a, b),
                     **deps([part], {(part, a): .8, (part, b): .8}))["answer"] is None
    with pytest.raises(ValueError):
        read_date("unknown", part, [])
