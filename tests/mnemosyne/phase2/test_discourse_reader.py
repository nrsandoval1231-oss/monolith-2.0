from discourse_reader import read_discourse


def lines(*rows):
    return [dict(text=text, date=f"2025-12-{day:02d}", speaker="user") for day, text in rows]


Q = "For the Aster project, give the leader and the count."
LINK = "The Aster project is also known as the Bracken project."
FACTS = [(12, "Neri was the leader of the Bracken project."), (13, "The Bracken project count was forty.")]


def test_unrelated_condition_does_not_qualify_link():
    src = lines((11, LINK + " If the merger completes, the depot opens."), *FACTS)
    result = read_discourse(Q, src)
    assert result["answer"] is not None
    assert result["evidence"] == [0, 1, 2]
    assert [b["evidence"] for b in result["bindings"]] == [[0, 1], [0, 2]]
    assert result["bindings"][0]["text"] == src[1]["text"]


def test_conditional_identity_is_not_a_proof():
    for text in (LINK[:-1] + " only if the merger completes.",
                 "If the merger completes, " + LINK[0].lower() + LINK[1:],
                 "It is rumored that " + LINK[0].lower() + LINK[1:]):
        assert read_discourse(Q, lines((11, text), *FACTS))["answer"] is None


def test_retraction_and_reinstatement_by_date():
    src = lines((11, LINK), *FACTS, (14, "The earlier claim was withdrawn."))
    # A separate unqualified statement cannot safely be linked to a particular pair.
    src = lines((11, LINK + " The earlier claim was withdrawn."), *FACTS)
    assert read_discourse(Q, src)["answer"] is None
    src = lines((15, "Reinstatement: " + LINK), (14, LINK + " The earlier claim was withdrawn."),
                *FACTS, (11, LINK))
    result = read_discourse(Q, src)
    assert result["answer"] is not None and result["evidence"] == [0, 2, 3]
    assert read_discourse(Q, list(reversed(src)))["answer"] == result["answer"]


def test_same_day_conflict_and_other_subject():
    src = lines((11, LINK), (11, "The Aster project is not known as the Bracken project."), *FACTS)
    assert read_discourse(Q, src)["answer"] is None
    src = lines((11, LINK), (14, "The Cedar project is not known as the Dahlia project."), *FACTS)
    assert read_discourse(Q, src)["answer"] is not None


def test_missing_dates_cannot_establish_identity():
    src = lines((11, LINK), *FACTS)
    src[0]["date"] = ""
    assert read_discourse(Q, src)["answer"] is None
def test_unscoped_later_retraction_blocks_older_link():
    src = lines((11, LINK), *FACTS, (14, "The earlier claim was withdrawn."))
    assert read_discourse(Q, src)["answer"] is None
    src.append(dict(text="Reinstatement: " + LINK, date="2025-12-15", speaker="user"))
    assert read_discourse(Q, src)["answer"] is not None
