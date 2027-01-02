from relation_state import read_relation_state

Q = "For the Atlas project, who led it and how many seats did it record?"
FACTS = ["Neri led the Boreal project.", "The Boreal project recorded forty seats."]


def rows(texts):
    return [dict(text=text, date=f"2025-12-{day:02d}", speaker="user")
            for day, text in texts]


def test_paraphrased_alias_requires_citation():
    result = read_relation_state(Q, rows([(11, "Atlas project and Boreal project are names for the same undertaking."),
                                          (12, FACTS[0]), (13, FACTS[1])]))
    assert result["answer"] == "; ".join(FACTS)
    assert [b["evidence"] for b in result["bindings"]] == [[0, 1], [0, 2]]


def test_withdrawal_and_reinstatement_use_dates():
    entries = [(15, "Reinstatement: the Atlas project is also known as the Boreal project."),
               (12, FACTS[0]), (14, "Correction: the Atlas project and the Boreal project are different projects."),
               (11, "The Atlas project is also known as the Boreal project."), (13, FACTS[1])]
    result = read_relation_state(Q, rows(entries))
    assert result["answer"] == "; ".join(FACTS)
    assert result["bindings"][0]["evidence"] == [0, 1]
    assert read_relation_state(Q, rows(entries[1:]))["answer"] is None
    assert read_relation_state(Q, rows(entries[1:][::-1]))["answer"] is None


def test_quote_and_conditional_cannot_establish_identity():
    for link in ('"The Atlas project is also known as the Boreal project."',
                 "If the Atlas project is also known as the Boreal project, check the records.",
                 "The Atlas project may be known as the Boreal project.",
                 "Someone said the Atlas project is also known as the Boreal project.",
                 "The Atlas project is not known as the Boreal project."):
        assert read_relation_state(Q, rows([(11, link), (12, FACTS[0]), (13, FACTS[1])]))["answer"] is None


def test_same_day_conflict_and_unrelated_correction():
    positive = "The Atlas project is also known as the Boreal project."
    negative = "The Atlas project is not known as the Boreal project."
    assert read_relation_state(Q, rows([(11, positive), (11, negative), (12, FACTS[0]),
                                       (13, FACTS[1])]))["answer"] is None
    result = read_relation_state(Q, rows([(11, positive), (12, FACTS[0]), (13, FACTS[1]),
                                         (15, "Correction: the Marble project venue changed.")]))
    assert result["answer"] == "; ".join(FACTS)
