from identity_state import read_state


def source(text, date):
    return dict(text=text, date=date, speaker="user")


Q = "For the Atlas project, who led it and how many seats did it record?"
LINK = "The Atlas project is also known as the Boreal project."
DENY = "The Atlas project is not known as the Boreal project."
WITHDRAW = ("Correction: the Atlas project and the Boreal project are different projects. "
            "The earlier identity claim was withdrawn.")
RESTORE = ("Reinstatement: the Atlas project is also known as the Boreal project. "
           "The earlier withdrawal was mistaken.")
FACTS = [source("Neri led the Boreal project.", "2025-12-12"),
         source("The Boreal project recorded forty seats.", "2025-12-13")]


def test_withdrawal_is_order_independent():
    rows = [source(LINK, "2025-12-11"), *FACTS, source(WITHDRAW, "2025-12-14")]
    assert read_state(Q, rows)["answer"] is None
    assert read_state(Q, rows[::-1])["answer"] is None


def test_reinstatement_cites_latest_and_literal_facts():
    rows = [source(RESTORE, "2025-12-15"), *FACTS, source(LINK, "2025-12-11"),
            source(WITHDRAW, "2025-12-14")]
    result = read_state(Q, rows)
    assert result["answer"] == "; ".join(x["text"] for x in FACTS)
    assert [b["evidence"] for b in result["bindings"]] == [[0, 1], [0, 2]]
    assert result["evidence"] == [0, 1, 2]


def test_same_day_conflict_and_missing_dates_block_bridge():
    rows = [source(LINK, "2025-12-11"), *FACTS, source(DENY, "2025-12-11")]
    assert read_state(Q, rows)["answer"] is None
    rows[-1]["date"] = ""
    assert read_state(Q, rows)["answer"] is None


def test_unrelated_correction_preserves_valid_bridge():
    rows = [source(LINK, "2025-12-11"), *FACTS,
            source("Correction: the Marble project venue changed.", "2025-12-14")]
    assert read_state(Q, rows)["evidence"] == [0, 1, 2]


def test_explicit_denial_supersedes_link():
    rows = [source(DENY, "2025-12-14"), *FACTS, source(LINK, "2025-12-11")]
    assert read_state(Q, rows)["answer"] is None
