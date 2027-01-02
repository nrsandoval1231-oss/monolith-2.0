from verb_lex import read_pair


def lines(*texts):
    return [{"text": t} for t in texts]


def test_two_wh_and_shared_topic():
    sources = lines("The Lilac bowl holds sand.", "Ada painted the Lilac bowl.",
                    "Bea painted the Violet bowl.", "The Lilac bowl stand holds tools.")
    for q in ("Who painted the Lilac bowl? What does the Lilac bowl hold?",
              "For the Lilac bowl, who painted it and what does it hold?"):
        result = read_pair(q, sources)
        assert [b["evidence"] for b in result["bindings"]] == [[1], [0]]
        assert result["countTrace"]["count"] == 2


def test_where_when():
    result = read_pair("Where is the Lilac bowl stored? When was the Lilac bowl painted?",
                       lines("The Lilac bowl was painted in 1998.",
                             "The Lilac bowl is stored in Rome.",
                             "The Violet bowl is stored in Paris."))
    assert [b["evidence"] for b in result["bindings"]] == [[1], [0]]


def test_qualified_conflicting_and_wrong_object():
    q = "Who painted the Lilac bowl?"
    for sources in [
        ("Ada painted the Violet bowl.",),
        ("Ada might have painted the Lilac bowl.",),
        ("Ada painted the Lilac bowl stand.",),
        ("Ada painted the Lilac bowl.", "Bea painted the Lilac bowl."),
        ("Ada painted the Lilac bowl.", "The claim was retracted."),
        ("Ada painted the Lilac bowl.", "The Lilac bowl was not painted by Ada."),
    ]:
        assert read_pair(q, lines(*sources))["answer"] is None


def test_no_duplicate_or_missing_bindings():
    q = "Who painted the Lilac bowl? What does the Lilac bowl hold?"
    assert read_pair(q, lines("Ada painted the Lilac bowl."))["answer"] is None
    result = read_pair("Who painted the Lilac bowl?", lines(
        "Ada painted the Lilac bowl.", "Ada painted the Lilac bowl."))
    assert result["evidence"] == [0]
