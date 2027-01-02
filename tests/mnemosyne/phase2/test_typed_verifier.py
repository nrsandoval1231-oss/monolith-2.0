from slot_align import read_align
from typed_verifier import verify_typed


def lines(*texts):
    return [{"text": text} for text in texts]


def proposal(text, index=0):
    return {"answer": text, "evidence": [index],
            "bindings": [{"text": text, "evidence": [index]}], "tokens": 0,
            "countTrace": {"count": 1, "tokens": 0, "invalid": False}}


def test_quantity_and_original_preserved():
    q = "What was Cedar's budget?"
    source = lines("Cedar's budget was 42 million.")
    p = read_align(q, source)
    assert verify_typed(q, source, p) == (p, "verified")


def test_missing_quantity_and_wrong_subject():
    q = "What was Cedar's budget?"
    for text, reason in (("Cedar's budget was approved.", "missing_typed_value"),
                         ("Cedar's budget was approved by 42 people.", "missing_typed_value"),
                         ("Birch's budget was 42.", "role_mismatch"),
                         ("Cedar's budget was 2024.", "missing_typed_value")):
        reply, why = verify_typed(q, lines(text), proposal(text))
        assert reply["answer"] is None and why == reason


def test_modal_and_contrary_evidence():
    q = "What was Cedar's budget?"
    text = "Cedar's budget was 42."
    p = proposal(text)
    assert verify_typed(q, lines(text, "Cedar's budget was 43."), p)[1] == "contrary_evidence"
    assert verify_typed(q, lines(text + " This figure was retracted."), p)[1] == "contrary_evidence"
    assert verify_typed(q, lines("Cedar's budget will be 42."),
                        proposal("Cedar's budget will be 42."))[1] == "uncertain"
    assert verify_typed(q, lines("Cedar's budget may be 42."),
                        proposal("Cedar's budget may be 42."))[1] == "uncertain"


def test_direction_and_unrelated_scope():
    q = "Who leads Cedar?"
    good = "Birch leads Cedar."
    p = proposal(good)
    assert verify_typed(q, lines(good, "Cedar capacity was 42."), p) == (p, "verified")
    assert verify_typed(q, lines("Cedar leads Birch."), proposal("Cedar leads Birch."))[1] == "role_mismatch"
    assert verify_typed(q, lines(good, "Cedar leads Birch."), p)[1] == "contrary_evidence"


def test_class_noun_is_not_a_relation():
    q = "What was Cedar's project?"
    text = "Cedar's project was Birch."
    assert verify_typed(q, lines(text), proposal(text))[1] == "unsupported_question"
    q = "What was Cedar's budget?"
    text = "Cedar says Birch budget was 42."
    assert verify_typed(q, lines(text), proposal(text))[1] == "role_mismatch"


def test_date_and_no_proposal():
    q = "When did Cedar start?"
    p = proposal("Cedar started in May.")
    assert verify_typed(q, lines(p["answer"]), p) == (p, "verified")
    empty = {"answer": None, "evidence": [], "countTrace": p["countTrace"]}
    assert verify_typed(q, [], empty) == (empty, "no_proposal")


def test_rejection_preserves_trace():
    p = proposal("Cedar's budget was 42.")
    reply, reason = verify_typed("What was Cedar's budget?", lines("Other text."), p)
    assert reason == "invalid_citation" and reply["countTrace"] == p["countTrace"]
