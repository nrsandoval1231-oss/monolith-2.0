from slot_match import read_match


def lines(*texts):
    return [dict(text=text, date="2025-12-12", speaker="user") for text in texts]


def test_free_lexical_relation_and_inflections():
    result = read_match("Who calibrated the pressure sensor?", lines(
        "Neri calibrated the pressure sensor.", "Toma inspected the pressure sensor."))
    assert result["answer"] == "Neri calibrated the pressure sensor."
    assert result["bindings"] == [{"text": result["answer"], "evidence": [0]}]


def test_two_explicit_requests_keep_order_and_source_indices():
    result = read_match("Who inspected the turbine? What did Mara replace?", lines(
        "Mara replaced the valve.", "Darin inspected the turbine."))
    assert result["answer"] == "Darin inspected the turbine.; Mara replaced the valve."
    assert result["evidence"] == [0, 1]
    assert [b["evidence"] for b in result["bindings"]] == [[1], [0]]


def test_shared_scope_and_missing_fact():
    q = "For the Cedar project, who inspected it and when did it launch?"
    src = lines("Neri inspected the Cedar project.", "The Cedar project launched in 2021.",
                "Toma inspected the Birch project.")
    assert read_match(q, src)["evidence"] == [0, 1]
    assert read_match(q, src[:1])["answer"] is None


def test_conflicting_or_wrong_subject_claims_are_rejected():
    q = "Who inspected the Cedar project?"
    assert read_match(q, lines("Neri inspected the Birch project."))["answer"] is None
    assert read_match(q, lines("Neri inspected the Cedar project.",
                               "Toma inspected the Cedar project."))["answer"] is None
    assert read_match(q, lines("Neri never inspected the Cedar project."))["answer"] is None


def test_numeric_question_and_original_full_sentence():
    result = read_match("How many boats did Cedar record?", lines(
        "The directory changed. Cedar recorded forty boats. The hall closed."))
    assert result["answer"] == "Cedar recorded forty boats."
    assert result["evidence"] == [0]


def test_repeated_literal_claim_is_one_alternative():
    result = read_match("Who inspected the turbine?", lines(
        "Darin inspected the turbine.", "Darin inspected the turbine."))
    assert result["answer"] == "Darin inspected the turbine."
    assert result["evidence"] == [0]
def test_passive_does_not_reverse_actor_and_recipient():
    assert read_match("What did Cedar acquire?", lines(
        "Cedar was acquired by Birch."))["answer"] is None


def test_contradictory_negative_evidence_blocks_positive():
    assert read_match("Who inspected Cedar?", lines(
        "Neri inspected Cedar.", "Neri never inspected Cedar."))["answer"] is None
