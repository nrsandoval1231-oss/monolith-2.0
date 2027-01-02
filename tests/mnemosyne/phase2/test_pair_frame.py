from pair_frame import read_pair


def lines(*texts):
    return [{"text": text} for text in texts]


def test_two_named_questions_bind_in_request_order():
    r = read_pair("What was Cedar's budget? What was Birch's capacity?",
                  lines("Birch has a capacity of 80.", "Cedar's budget was 42.",
                        "Cedar has a capacity of 11."))
    assert r["answer"] == "Cedar's budget was 42.; Birch has a capacity of 80."
    assert [b["evidence"] for b in r["bindings"]] == [[1], [0]]
    assert r["evidence"] == [0, 1]
    assert r["countTrace"] == {"count": 2, "tokens": 0, "invalid": False}


def test_shared_topic_and_of_form():
    r = read_pair("Regarding Cedar, what was its budget? What was its capacity?",
                  lines("The irrelevant sentence.", "capacity of Cedar was 80.",
                        "Cedar has a budget of 42."))
    assert [b["evidence"] for b in r["bindings"]] == [[2], [1]]
    r = read_pair("What was the budget of Cedar? What was its capacity?",
                  lines("Cedar budget was 42.", "Cedar capacity was 80."))
    assert r["tokens"] == 0 and r["evidence"] == [0, 1]


def test_reject_wrong_subject_property_and_unsupported():
    for source in ("Birch's budget was 42.", "Cedar's capacity was 42.",
                   "Cedar's budget was not 42.", "Cedar's budget was possibly 42.",
                   "Cedar's budget was 42 if approved.", "Cedar's budget was 2024.",
                   "Cedar's budget was 42 or 43.", "Cedar's budget was 42?"):
        assert read_pair("What was Cedar's budget?", lines(source))["answer"] is None


def test_conflict_duplicate_and_missing_second():
    q = "What was Cedar's budget?"
    assert read_pair(q, lines("Cedar's budget was 42.", "Cedar has a budget of 43."))["answer"] is None
    assert read_pair(q, lines("Cedar's budget was 42.", "Cedar has a budget of 42."))["evidence"] == [0]
    assert read_pair("What was Cedar's budget? What was its capacity?",
                     lines("Cedar's budget was 42."))["answer"] is None


def test_unrelated_unsafe_does_not_veto():
    r = read_pair("What was Cedar's budget?",
                  lines("Birch's budget was not 10. Cedar's budget was 42."))
    assert r["answer"] == "Cedar's budget was 42."


def test_no_unbound_pronouns_or_extra_questions():
    for q in ("What was its budget?", "What was Cedar's budget? What was Cedar's budget?",
              "What was Cedar's budget? What was its capacity? What was its height?"):
        assert read_pair(q, lines("Cedar's budget was 42."))["answer"] is None

def test_qualified_competing_assertions_veto():
    q = "What was Cedar's budget?"
    for source in ("Cedar's budget might be 43.", "Cedar might have a budget of 43.",
                   "Cedar does not have a budget of 43.", "Cedar's budget was roughly 43."):
        assert read_pair(q, lines("Cedar's budget was 42.", source))["answer"] is None


def test_property_initial_capitalization():
    assert read_pair("What was the budget of Cedar?",
                     lines("Budget of Cedar was 42."))["evidence"] == [0]
