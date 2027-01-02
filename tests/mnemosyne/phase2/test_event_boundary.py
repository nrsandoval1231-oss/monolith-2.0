from event_boundary import read_boundary


def lines(*sentences):
    return [{"text": s} for s in sentences]


def test_lowercase_multiword_actor():
    data = lines("The northern review team filed 12 reports.")
    result = read_boundary("How many reports did the northern review team file?", data)
    assert result["evidence"] == [0]
    assert result["countTrace"]["count"] == 1


def test_object_with_prepositional_modifier():
    data = lines("Cedar assigned Birch to the field office.")
    result = read_boundary("Who did Cedar assign to the field office?", data)
    assert result["evidence"] == [0]
    assert result["bindings"][0]["text"] == data[0]["text"]


def test_direction_and_modifier_are_required():
    data = lines("Birch assigned Cedar to the field office.")
    assert read_boundary("Who did Cedar assign to the field office?", data)["answer"] is None
    assert read_boundary("Who did Birch assign to the city office?", data)["answer"] is None


def test_quantity_with_modifier_and_date():
    data = lines("The northern review team filed 12 reports for the audit in 2022.")
    q = "How many reports did the northern review team file for the audit in 2022?"
    assert read_boundary(q, data)["evidence"] == [0]
    assert read_boundary(q.replace("2022", "2021"), data)["answer"] is None


def test_conflicting_or_conditional_evidence_abstains():
    data = lines("Cedar assigned Birch to the field office.",
                 "Cedar did not assign Birch to the field office.")
    assert read_boundary("Who did Cedar assign to the field office?", data)["answer"] is None
    data = lines("Cedar assigned Birch to the field office.",
                 "Cedar assigned Alder to the field office.")
    assert read_boundary("Who did Cedar assign to the field office?", data)["answer"] is None


def test_two_requests_in_order():
    data = lines("The northern team filed 12 reports.",
                 "Cedar assigned Birch to the field office.")
    result = read_boundary("Who did Cedar assign to the field office? How many reports did the northern team file?", data)
    assert [b["evidence"] for b in result["bindings"]] == [[1], [0]]
    assert result["tokens"] == 0
