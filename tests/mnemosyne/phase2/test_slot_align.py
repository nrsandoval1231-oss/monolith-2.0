from slot_align import read_align


def lines(*texts):
    return [{"text": text} for text in texts]


def test_two_properties_are_globally_assigned():
    r = read_align("For the Cedar project, what was its budget and its capacity?",
                   lines("The Cedar project has a capacity of 80.",
                         "The Cedar project has a budget of 42 million.",
                         "The Birch project has a budget of 30 million."))
    assert r["evidence"] == [0, 1]
    assert [b["evidence"] for b in r["bindings"]] == [[1], [0]]
    assert r["tokens"] == 0 and r["countTrace"]["count"] == 2


def test_independent_question_marks_keep_subjects():
    r = read_align("What was Cedar's budget? What was Birch's capacity?",
                   lines("Birch has a capacity of 80.", "Cedar has a budget of 42.",
                         "Birch has a budget of 19."))
    assert [b["evidence"] for b in r["bindings"]] == [[1], [0]]


def test_single_morphological_match():
    r = read_align("What was Cedar's estimated cost?",
                   lines("Cedar estimated the cost at 12.", "Birch estimated the cost at 20."))
    assert r["evidence"] == [0]


def test_wrong_subject_missing_and_uncertain_abstain():
    for source in ("Birch has a budget of 42.", "Cedar might have a budget of 42.",
                   "Cedar does not have a budget of 42.", "Cedar has a capacity of 42."):
        assert read_align("What was Cedar's budget?", lines(source))["answer"] is None


def test_ties_abstain_and_duplicates_do_not_create_extra_facts():
    q = "What was Cedar's budget?"
    assert read_align(q, lines("Cedar budget was 42.", "Cedar budget was 43."))["answer"] is None
    assert read_align(q, lines("Cedar budget was 42.", "Cedar budget was 42."))["evidence"] == [0]
    q = "What was Cedar's budget? What was Cedar's budget?"
    assert read_align(q, lines("Cedar budget was 42."))["answer"] is None


def test_unrelated_conditional_sentence_does_not_remove_valid_evidence():
    r = read_align("What was Cedar's budget?",
                   lines("Cedar budget was 42. Birch might have a budget of 30."))
    assert r["answer"] == "Cedar budget was 42."


def test_oversplit_reports_three_without_attempting_assignment():
    r = read_align("What was Cedar's budget? What was its capacity? When did it start?",
                   lines("Cedar budget was 42."))
    assert r["answer"] is None
    assert r["countTrace"] == {"count": 3, "tokens": 0, "invalid": False}
