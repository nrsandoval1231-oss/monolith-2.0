from attribute_align import read_pair

LINES = [{"text": "The exhibition opened yesterday."},
         {"text": "Linen covers the Lilac sign."},
         {"text": "Mara hung the Lilac sign."},
         {"text": "Ada hung the Violet sign."}]


def test_attribute_and_shared_topic():
    for question in ("Which fabric covers the Lilac sign? Who hung the Lilac sign?",
                     "For the Lilac sign, who hung it and what fabric covers it?",
                     "Who hung the Lilac sign and what covers it?"):
        result = read_pair(question, LINES)
        assert result["answer"]
        assert {tuple(b["evidence"]) for b in result["bindings"]} == {(1,), (2,)}


def test_object_request():
    lines = [{"text": "The Lilac sign covers the window."},
             {"text": "Mara hung the Lilac sign."}]
    result = read_pair("What does the Lilac sign cover? Who hung the Lilac sign?", lines)
    assert [b["evidence"] for b in result["bindings"]] == [[0], [1]]


def test_reject_ambiguity_qualification_and_wrong_roles():
    question = "What covers the Lilac sign? Who hung the Lilac sign?"
    for replacement in ("Silk may cover the Lilac sign.", "Silk covers the Lilac sign stand.",
                        "The Lilac sign covers silk.", "Silk covers the Violet sign.",
                        "Silk does not cover the Lilac sign."):
        lines = [{"text": replacement}, LINES[2]]
        assert read_pair(question, lines)["answer"] is None
    assert read_pair(question, LINES + [{"text": "Silk covers the Lilac sign."}])["answer"] is None
    assert read_pair(question, [LINES[1]])["answer"] is None


def test_no_mutation_and_exact_evidence():
    lines = [dict(line) for line in LINES]
    result = read_pair("For the Lilac sign, who hung it and what covers it?", lines)
    assert [b["text"] for b in result["bindings"]] == [lines[2]["text"], lines[1]["text"]]
    assert lines == LINES


def test_reported_and_passive_roles_are_not_direct_answers():
    question = "What covers the Lilac sign? Who hung the Lilac sign?"
    for text in ("Mara said Ada hung the Lilac sign.",
                 "Ada and Mara hung the Lilac sign.",
                 "The Lilac sign was hung by Mara."):
        assert read_pair(question, [LINES[1], {"text": text}])["answer"] is None
    q = "What does the Lilac sign cover? Who hung the Lilac sign?"
    lines = [{"text": "The Lilac sign was covered by linen."}, LINES[2]]
    assert read_pair(q, lines)["answer"] is None
