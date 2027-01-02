from assignment_guard import guard_assignment
from slot_align import read_align


def lines(*texts):
    return [{"text": text} for text in texts]


def test_preserves_verified_shape_and_unrelated_scope():
    q = "What was Cedar's budget?"
    source = lines("Cedar budget was 42.", "Birch budget was 30.",
                   "Cedar capacity was uncertain.")
    proposal = read_align(q, source)
    assert proposal["answer"]
    assert guard_assignment(q, source, proposal) == proposal


def test_conflicting_value_veto_preserves_trace():
    q = "What was Cedar's budget?"
    source = lines("Cedar budget was 42.")
    proposal = read_align(q, source)
    result = guard_assignment(q, source + lines("Cedar budget was 43."), proposal)
    assert result["answer"] is None
    assert result["countTrace"] == proposal["countTrace"]


def test_local_retraction_but_not_unrelated_retraction():
    q = "What was Cedar's budget?"
    source = lines("Cedar budget was 42.")
    proposal = read_align(q, source)
    assert guard_assignment(q, lines("Cedar budget was 42. This figure was retracted."), proposal)["answer"] is None
    assert guard_assignment(q, source + lines("Birch budget was 30. This figure was retracted."), proposal) == proposal


def test_role_reversal_veto():
    q = "Who leads Cedar?"
    source = lines("Birch leads Cedar.")
    proposal = read_align(q, source)
    assert proposal["answer"]
    assert guard_assignment(q, source + lines("Cedar leads Birch."), proposal)["answer"] is None


def test_independent_bindings_and_fabrication():
    q = "What was Cedar's budget? What was Birch's capacity?"
    source = lines("Cedar budget was 42.", "Birch capacity was 80.")
    proposal = read_align(q, source)
    assert guard_assignment(q, source, proposal) == proposal
    changed = {**proposal, "answer": "invented"}
    assert guard_assignment(q, source, changed)["answer"] is None


def test_same_subject_conditional_alternative_veto():
    q = "What was Cedar's budget?"
    source = lines("Cedar budget was 42.")
    proposal = read_align(q, source)
    assert guard_assignment(q, source + lines("Cedar budget might be 43."), proposal)["answer"] is None
