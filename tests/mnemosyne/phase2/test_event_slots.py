from event_slots import read_events


def lines(*items):
    return [{"text": s} for s in items]


def test_directed_roles_and_order():
    data = lines("Cedar hired Birch in May 2021.", "Birch hired Alder in June 2022.")
    result = read_events("Who hired Birch? When did Birch hire Alder?", data)
    assert result["evidence"] == [0, 1]
    assert result["bindings"][0]["evidence"] == [0]
    assert result["countTrace"]["count"] == 2
    assert result["tokens"] == 0
    assert read_events("Who did Birch hire?", data)["evidence"] == [1]


def test_quantity_and_date_are_distinct():
    data = lines("Cedar filed 12 reports in May 2020.")
    result = read_events("How many reports did Cedar file? When did Cedar file reports?", data)
    assert len(result["bindings"]) == 2
    assert result["evidence"] == [0]


def test_open_relation_and_subject_reversal():
    data = lines("Alder assembled the rotor.", "Birch assembled the casing.")
    assert read_events("Who assembled the rotor?", data)["evidence"] == [0]
    assert read_events("Who did the rotor assemble?", data)["answer"] is None


def test_modal_and_ambiguous_events_abstain():
    assert read_events("Who hired Birch?", lines("Cedar may hire Birch."))["answer"] is None
    assert read_events("Who hired Birch?", lines("Cedar hired Birch.", "Alder hired Birch."))["answer"] is None


def test_intransitive_temporal():
    result = read_events("When did Cedar open?", lines("Cedar opened in 2019."))
    assert result["evidence"] == [0]


def test_conditional_is_not_evidence():
    assert read_events("Who hired Birch?", lines("If Cedar hired Birch, work began."))["answer"] is None

def test_requested_date_cannot_use_stale_event():
    data = lines("Cedar hired Birch in 2019.")
    assert read_events("Who hired Birch in 2021?", data)["answer"] is None
    assert read_events("Who hired Birch in 2019?", data)["evidence"] == [0]


def test_explicit_contradiction_vetoes_affirmative():
    data = lines("Cedar hired Birch.", "Cedar did not hire Birch.")
    assert read_events("Who hired Birch?", data)["answer"] is None
