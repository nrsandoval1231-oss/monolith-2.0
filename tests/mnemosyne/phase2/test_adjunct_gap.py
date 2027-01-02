from adjunct_gap import read_adjunct


def lines(*texts):
    return [{"text": text} for text in texts]


def test_quantity_before_exact_date_scope():
    source = lines("Cedar budget was 42 in 2024.", "Cedar budget was 51 in 2025.")
    r = read_adjunct("What was Cedar's budget in 2024?", source)
    assert r["evidence"] == [0] and r["answer"] == source[0]["text"]


def test_whom_with_direction_and_scope():
    source = lines("Cedar appointed Birch in 2024.")
    assert read_adjunct("Whom did Cedar appoint in 2024?", source)["evidence"] == [0]
    assert read_adjunct("Whom did Birch appoint in 2024?", source)["answer"] is None


def test_count_noun_before_scope():
    source = lines("Cedar hired 42 staff in 2024.", "Cedar hired 50 staff in 2025.")
    assert read_adjunct("How many staff did Cedar hire in 2024?", source)["evidence"] == [0]


def test_polarity_and_conflicting_scoped_values():
    q = "What was Cedar's budget in 2024?"
    for source in (lines("Cedar budget was not 42 in 2024."),
                   lines("Cedar budget was 42 in 2024.", "Cedar budget was 43 in 2024."),
                   lines("Cedar budget was 42 in 2024. This figure was retracted.")):
        r = read_adjunct(q, source)
        assert r["answer"] is None and "bindings" not in r


def test_two_scopes_and_indices():
    source = lines("Cedar budget was 42 in 2024.", "Birch budget was 53 in 2025.")
    r = read_adjunct("What was Cedar's budget in 2024? What was Birch's budget in 2025?", source)
    assert [b["evidence"] for b in r["bindings"]] == [[0], [1]]
    assert r["tokens"] == 0 and r["countTrace"]["count"] == 2
