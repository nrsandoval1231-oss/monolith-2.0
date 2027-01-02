from pair_lex import read_pair


def lines(*texts):
    return [{"text": text} for text in texts]


def test_scoped_pair_order_and_exact_sentences():
    result = read_pair("For the Cedar project, what was its budget and its capacity?", lines(
        "The Cedar project has a capacity of 80.",
        "The Cedar project has a budget of 42 million.",
        "The Birch project has a budget of 30 million."))
    assert [b["evidence"] for b in result["bindings"]] == [[1], [0]]
    assert result["answer"] == "The Cedar project has a budget of 42 million.; The Cedar project has a capacity of 80."
    assert result["evidence"] == [0, 1]
    for question in ("What was Cedar's budget and capacity?",
                     "What was the budget and capacity of Cedar?"):
        result = read_pair(question, lines("Cedar budget was 42.", "Cedar capacity was 80."))
        assert [b["evidence"] for b in result["bindings"]] == [[0], [1]]
    assert result["countTrace"]["count"] == 2
    assert result["tokens"] == 0


def test_two_questions_and_shared_topic():
    result = read_pair("What was Cedar's budget? What was Birch's capacity?", lines(
        "Birch capacity was 80.", "Cedar's budget was 42."))
    assert [b["evidence"] for b in result["bindings"]] == [[1], [0]]
    result = read_pair("What was Cedar's budget and its capacity?", lines(
        "Cedar has a budget of 42.", "Cedar has a capacity of 80."))
    assert result["evidence"] == [0, 1]


def test_missing_unsafe_and_conflicting():
    question = "What was Cedar's budget?"
    for texts in [
        ("Birch budget was 42.",),
        ("Cedar might have a budget of 42.",),
        ("Cedar budget was not 42.",),
        ("Cedar budget was 42.", "Cedar budget was 43."),
        ("Cedar budget was 42.", "Cedar budget was withdrawn."),
        ("Cedar budget was 42.", "That figure was retracted."),
        ("Cedar budget was 2025.",),
    ]:
        assert read_pair(question, lines(*texts))["answer"] is None


def test_duplicates_and_missing_second_property():
    assert read_pair("What was Cedar's budget?", lines(
        "Cedar budget was 42.", "Cedar budget was 42."))["evidence"] == [0]
    assert read_pair("What was Cedar's budget and its capacity?", lines(
        "Cedar budget was 42."))["answer"] is None
