"""Synthetic tests for same-turn identity references."""
from copy import deepcopy

from reference_guard import validate_reference

QUESTION = "For the Nimbus project, give the leader and the count."
LINK = "The Nimbus project is also known as the Solstice project."
FACTS = ["Rina led the Solstice project.", "The Solstice project count was fifty."]


def proposal():
    return {"answer": "; ".join(FACTS), "evidence": [0, 1, 2], "tokens": 0,
            "countTrace": {"count": 2, "tokens": 0, "invalid": False},
            "bindings": [{"text": fact, "evidence": [0, i]} for i, fact in enumerate(FACTS, 1)]}


def lines(link, extra=()):
    return [{"text": text, "date": "2025-03-02", "speaker": "user"}
            for text in [link, *FACTS, *extra]]


def test_same_turn_qualifiers_reject_and_preserve_input():
    for suffix in ("This identification is conditional on the merger completing.",
                   "That link was withdrawn.", "The earlier identity claim remains uncertain.",
                   "This assertion is not confirmed."):
        source, result = lines(LINK + " " + suffix), proposal()
        original = deepcopy((source, result))
        rejected = validate_reference(QUESTION, source, result)
        assert rejected["answer"] is None and rejected["countTrace"] == result["countTrace"]
        assert (source, result) == original


def test_unrelated_condition_and_explicit_reaffirmation():
    for suffix in ("If the merger completes, the annex opens.",
                   "This identification was withdrawn. This identification is confirmed again.",
                   "This identification was withdrawn. The identity of Nimbus and Solstice is confirmed again."):
        result = proposal()
        assert validate_reference(QUESTION, lines(LINK + " " + suffix), result) is result


def test_uncited_same_turn_qualification_requires_newer_cited_proof():
    source = lines(LINK, ["The Nimbus project is also known as the Solstice project. "
                          "This identification was withdrawn."])
    source[3]["date"] = "2025-03-03"
    assert validate_reference(QUESTION, source, proposal())["answer"] is None
    source[3]["date"] = "2025-03-01"
    result = proposal()
    assert validate_reference(QUESTION, source, result) is result


def test_unrelated_identity_does_not_revoke():
    source = lines(LINK + " The Cedar project is also known as the Elm project. "
                   "This identification was withdrawn.")
    result = proposal()
    assert validate_reference(QUESTION, source, result) is result


def test_named_withdrawal_and_later_reaffirmation_in_same_turn():
    withdrawal = " The identity of Nimbus and Solstice was withdrawn."
    assert validate_reference(QUESTION, lines(LINK + withdrawal), proposal())["answer"] is None
    result = proposal()
    restored = LINK + withdrawal + " The identity of Nimbus and Solstice is confirmed again."
    assert validate_reference(QUESTION, lines(restored), result) is result
