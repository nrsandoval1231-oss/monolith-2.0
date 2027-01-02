from answer_gap import read_gap


def lines(*texts):
    return [{"text": text} for text in texts]


def test_property_and_two_independent_questions():
    source = lines("Birch capacity was 80.", "Cedar budget was 42.", "Maple budget was 18.")
    r = read_gap("What was Cedar's budget? What was Birch's capacity?", source)
    assert [b["evidence"] for b in r["bindings"]] == [[1], [0]]
    assert r["answer"] == "Cedar budget was 42.; Birch capacity was 80."
    assert r["countTrace"] == {"count": 2, "tokens": 0, "invalid": False}


def test_subject_and_object_gaps():
    source = lines("Birch leads Cedar.")
    assert read_gap("Who leads Cedar?", source)["evidence"] == [0]
    assert read_gap("Who leads Birch?", source)["answer"] is None
    assert read_gap("What did Cedar approve?", lines("Cedar approved the budget."))["evidence"] == [0]
    assert read_gap("What did Birch approve?", lines("Cedar approved the budget."))["answer"] is None


def test_dates_and_locations_are_typed():
    assert read_gap("When did Cedar start?", lines("Cedar started in May."))["evidence"] == [0]
    assert read_gap("When did Cedar start?", lines("Cedar started in Boston."))["answer"] is None
    assert read_gap("Where is Cedar located?", lines("Cedar is located in Boston."))["evidence"] == [0]


def test_missing_numeric_values_and_conflicts_abstain():
    q = "What was Cedar's budget?"
    for source in (lines("Cedar budget was approved."),
                   lines("Cedar budget was 42.", "Cedar budget was 43."),
                   lines("Cedar budget was 42. This figure was retracted."),
                   lines("Cedar budget was 42.", "Cedar budget may be 43."),
                   lines("Cedar budget will be 42.")):
        assert read_gap(q, source)["answer"] is None


def test_unrelated_scope_and_duplicate_evidence():
    q = "What was Cedar's budget?"
    r = read_gap(q, lines("Cedar budget was 42.", "Birch budget might be 43.", "Cedar budget was 42."))
    assert r["evidence"] == [0] and r["tokens"] == 0


def test_oversplit():
    r = read_gap("Who leads Cedar? When did Birch start? What was Maple's budget?", [])
    assert r["answer"] is None and r["countTrace"]["count"] == 3
