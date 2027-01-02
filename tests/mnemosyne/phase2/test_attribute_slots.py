from attribute_slots import read_pair


def lines(*texts):
    return [{"text": t} for t in texts]


def test_typed_subject_and_object_with_intro():
    q = "What fabric covers the Amber chair? Which dye colors the Indigo scarf?"
    result = read_pair(q, lines("The workshop is quiet. Linen covers the Amber chair.",
                                "Madder colors the Indigo scarf."))
    assert [b["evidence"] for b in result["bindings"]] == [[0], [1]]
    assert result["bindings"][0]["text"] == "Linen covers the Amber chair."


def test_shared_topic_and_independent_selection():
    q = "For the Amber chair, what fabric covers it and who built it?"
    result = read_pair(q, lines("Otis built the Amber chair.", "Linen covers the Amber chair."))
    assert [b["evidence"] for b in result["bindings"]] == [[1], [0]]


def test_object_slot_and_exact_entity_role():
    q = "Which dye did Mira use on the Amber cloth? What fabric did Nola select for the Ivory chair?"
    result = read_pair(q, lines("Mira used indigo on the Amber cloth.",
                                "Nola selected linen for the Ivory chair.",
                                "Mira used ochre on the Violet cloth."))
    assert [b["evidence"] for b in result["bindings"]] == [[0], [1]]


def test_conflicts_missing_and_qualified():
    q = "What fabric covers the Amber chair? Which dye colors the Indigo scarf?"
    for extra in ("Silk covers the Amber chair.", "Silk might cover the Amber chair."):
        assert not read_pair(q, lines("Linen covers the Amber chair.",
                                      "Madder colors the Indigo scarf.", extra))["answer"]
    assert not read_pair(q, lines("Linen covers the Amber chair stand.",
                                  "Madder colors the Indigo scarf."))["answer"]
    assert not read_pair(q, lines("The Amber chair covers linen.",
                                  "Madder colors the Indigo scarf."))["answer"]


def test_duplicate_literal_claim_and_passive():
    q = "What fabric was the Amber chair covered with? Who built the Amber chair?"
    result = read_pair(q, lines("The Amber chair was covered with linen.",
                                "Otis built the Amber chair.",
                                "The Amber chair was covered with linen."))
    assert [b["evidence"] for b in result["bindings"]] == [[0], [1]]

def test_passive_subject_slot():
    q = "What fabric is used for the Amber chair? Who built the Indigo table?"
    result = read_pair(q, lines("Linen is used for the Amber chair.", "Otis built the Indigo table."))
    assert [b["evidence"] for b in result["bindings"]] == [[0], [1]]
