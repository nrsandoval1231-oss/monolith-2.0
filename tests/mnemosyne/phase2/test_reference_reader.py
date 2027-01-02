from reference_reader import read_reference


def lines(*rows):
    return [dict(text=text, date=f"2025-12-{day:02d}", speaker="user") for day, text in rows]


Q = "For the Aster project, give the leader and the count."
LINK = "The Aster project is also known as the Bracken project."
FACTS = [(12, "Neri was the leader of the Bracken project."),
         (13, "The Bracken project count was forty.")]


def test_attached_conditional_prevents_identity_proof():
    for note in ("This link holds only if the merger completes.",
                 "The earlier claim is unconfirmed.",
                 "That identification was withdrawn.",
                 "It is unrelated. This identity is conditional on approval."):
        src = lines((11, LINK + " " + note), *FACTS)
        assert read_reference(Q, src)["answer"] is None


def test_separate_unrelated_condition_preserves_literal_sources():
    src = lines((11, LINK + " If the merger completes, the depot opens."), *FACTS)
    result = read_reference(Q, src)
    assert result["answer"]
    assert result["evidence"] == [0, 1, 2]
    assert [b["evidence"] for b in result["bindings"]] == [[0, 1], [0, 2]]
    assert [b["text"] for b in result["bindings"]] == [src[1]["text"], src[2]["text"]]


def test_later_reference_in_different_turn_and_reinstatement():
    src = lines((11, LINK), *FACTS, (14, "The earlier identity is unconfirmed."))
    assert read_reference(Q, src)["answer"] is None
    src.append(dict(text="Reinstatement: " + LINK, date="2025-12-15", speaker="user"))
    result = read_reference(Q, src)
    assert result["answer"] and result["evidence"] == [1, 2, 4]
    assert read_reference(Q, list(reversed(src)))["answer"] == result["answer"]


def test_older_reference_does_not_override_newer_assertion():
    src = lines((14, LINK), *FACTS, (11, "That identity was withdrawn."))
    assert read_reference(Q, src)["answer"]
    src[-1]["date"] = "2025-12-14"
    assert read_reference(Q, src)["answer"] is None


def test_unrelated_explicit_identity_retraction_is_scoped():
    src = lines((11, LINK), *FACTS,
                (14, "The Cedar project is not known as the Dahlia project."))
    assert read_reference(Q, src)["answer"]