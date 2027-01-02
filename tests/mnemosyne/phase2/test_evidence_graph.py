import pytest

from evidence_graph import read_graph


def lines(*texts):
    return [{"text": t, "date": "", "speaker": ""} for t in texts]


def deps(*roles):
    return dict(roles_fn=lambda q: list(roles),
                event_years_fn=lambda c: {"2021"} if "in 2021" in c else set())


def test_two_quantities_shared_subject_and_date():
    source = lines("Cedar's capacity was forty seats in 2021.",
                   "Cedar's budget was 80 dollars in 2021.",
                   "Maple's budget was 90 dollars in 2021.")
    result = read_graph("graphstrict", "What were Cedar's budget and capacity in 2021?",
                        source, **deps("budget", "capacity"))
    assert result["bindings"] == [{"text": source[1]["text"], "evidence": [1]},
                                  {"text": source[0]["text"], "evidence": [0]}]
    assert result["countTrace"] == {"count": 2, "tokens": 0, "invalid": False}


def test_strict_subject_fence_and_loose_variant():
    source = lines("Maple's budget was 80 dollars.")
    question = "What was Cedar's budget?"
    assert read_graph("graphstrict", question, source, **deps("budget"))["answer"] is None
    assert read_graph("graphloose", question, source, **deps("budget"))["answer"] == source[0]["text"]


def test_missing_number_date_and_uncertainty():
    question = "What was Cedar's budget in 2021?"
    for claim in ("Cedar's budget was approved in 2021.",
                  "Cedar's budget was 80 dollars in 2020.",
                  "Cedar's budget might be 80 dollars in 2021."):
        assert read_graph("graphstrict", question, lines(claim),
                          **deps("budget"))["answer"] is None


def test_distinct_literals_with_equal_support_abstain():
    source = lines("Cedar's budget was 80 dollars.", "Cedar's budget was 90 dollars.")
    assert read_graph("graphstrict", "What was Cedar's budget?", source,
                      **deps("budget"))["answer"] is None


def test_one_line_two_clauses_and_duplicate_copy():
    source = lines("Cedar's budget was 80 dollars; Cedar's capacity was forty seats.",
                   "Cedar's budget was 80 dollars")
    result = read_graph("graphstrict", "What were Cedar's budget and capacity?",
                        source, **deps("budget", "capacity"))
    assert result["evidence"] == [0]
    assert len(result["bindings"]) == 2


def test_single_and_empty_roles_and_unknown_mode():
    source = lines("Cedar's budget was 80 dollars.")
    assert read_graph("graphstrict", "What was Cedar's budget?", source,
                      **deps("budget"))["countTrace"]["count"] == 1
    assert read_graph("graphstrict", "Question", source, **deps())["answer"] is None
    with pytest.raises(ValueError):
        read_graph("other", "Question", source)


def test_agent_and_time_require_the_requested_event():
    source = lines("Nora approved Cedar.", "Cedar was approved on Monday.",
                   "Mira rejected Cedar.")
    result = read_graph("graphstrict", "Who approved Cedar and when was Cedar approved?",
                        source, **deps("who approved", "when approved"))
    assert result["bindings"] == [{"text": source[0]["text"], "evidence": [0]},
                                  {"text": source[1]["text"], "evidence": [1]}]


def test_place_rejects_date_only():
    assert read_graph("graphstrict", "Where did Cedar launch?",
                      lines("Cedar launched in 2021."), **deps("where launch"))["answer"] is None


def test_frozen_graphstrict_wrong_subject_counterexample():
    """Characterize a rejection of the frozen study arm. Both sources concern another trial."""
    sources = lines("Neri was the leader of the Boreal trial in 2020.",
                    "The Boreal trial count was forty in 2020.")
    result = read_graph("graphstrict", "For the Atlas trial in 2020, give the leader and the count.", sources)
    assert result["answer"] and set(result["evidence"]) == {0, 1}
