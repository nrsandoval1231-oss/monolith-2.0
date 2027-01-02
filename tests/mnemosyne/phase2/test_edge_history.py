from edge_history import read_edges

Q = "For the Atlas project, who led it and how many seats did it record?"
FACTS = ["Neri led the Boreal project.", "The Boreal project recorded forty seats."]


def rows(events):
    return [dict(text=text, date=f"2025-12-{day:02d}", speaker="user") for day, text in events]


LINK = "The Atlas project is also known as the Boreal project."
REJECT = "Correction: the Atlas project and the Boreal project are different projects."


def test_reordered_retraction_and_reinstatement():
    base = [(11, LINK), (12, FACTS[0]), (13, FACTS[1]), (14, REJECT)]
    assert read_edges(Q, rows(base))["answer"] is None
    restored = [(15, "Reinstatement: the Atlas project and the Boreal project are names for the same undertaking."),
                *base[::-1]]
    result = read_edges(Q, rows(restored))
    assert result["answer"] == "; ".join(FACTS)
    assert result["evidence"] == [0, 2, 3]


def test_qualifying_clause_and_quotation():
    for link in (LINK + " This identity claim was withdrawn.",
                 LINK + " The earlier assertion is false.",
                 '"The Atlas project is also known as the Boreal project."',
                 "If the Atlas project is also known as the Boreal project, check it."):
        assert read_edges(Q, rows([(11, link), (12, FACTS[0]), (13, FACTS[1])]))["answer"] is None


def test_unrelated_correction_and_mistaken_withdrawal():
    link = LINK + " The earlier withdrawal was mistaken."
    result = read_edges(Q, rows([(11, link), (12, FACTS[0]), (13, FACTS[1]),
                                 (14, "Correction: the Marble project venue changed.")]))
    assert result["answer"] == "; ".join(FACTS)


def test_same_day_denial_and_missing_date():
    data = rows([(11, LINK), (11, "The Atlas project is not known as the Boreal project."),
                 (12, FACTS[0]), (13, FACTS[1])])
    assert read_edges(Q, data)["answer"] is None
    data[1]["date"] = ""
    assert read_edges(Q, data)["answer"] is None
