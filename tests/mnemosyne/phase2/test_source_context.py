"""Regression checks for source-local contradictions in lexical answers."""
from copy import deepcopy

from source_context import conflicts
from verb_reader import read_fallback


QUESTION = "What does the cargo weigh?"
CLAIM = "The cargo weighs 12."


def source(text, **changes):
    return dict(text=text, speaker="user", date="2026-09-02", turn=4, **changes)


def answer():
    return dict(answer=CLAIM, evidence=[0], bindings=[dict(text=CLAIM, evidence=[0])])


def test_adjacent_rival_and_polarity_without_mutation():
    question = "Where is the Lilac bowl stored?"
    claim = "The Lilac bowl is stored in Rome."
    for tail in ("Another account reports Paris.", "That report was mistaken."):
        result = read_fallback("verblex", question, [source(claim)])
        lines = [source(claim), source(tail)]
        assert result["answer"]
        before = deepcopy((lines, result))
        assert conflicts(question, lines, result)
        assert (lines, result) == before


def test_boundaries_and_gaps():
    for changes in (dict(turn=5), dict(turn=None), dict(turn=True),
                    dict(speaker="assistant"), dict(date="2026-09-03"),
                    dict(speaker=""), dict(date="")):
        for tail in ("Another account reports 14.", "That report was mistaken."):
            lines = [source(CLAIM), {**source(tail), **changes}]
            assert not conflicts(QUESTION, lines, answer())
    assert not conflicts(QUESTION, [source(CLAIM), source(""), source("Another account reports 14.")], answer())
    assert not conflicts(QUESTION, [dict(text=CLAIM), dict(text="Another account reports 14.")], answer())


def test_agreement_unrelated_uncertainty_and_nonadjacent():
    for tail in ("Another account reports 12.", "Another account reports 14 for the vessel.",
                 "Another account may report 14.", "The register is open. Another account reports 14."):
        assert not conflicts(QUESTION, [source(CLAIM), source(tail)], answer())
    assert not conflicts(QUESTION, [source(CLAIM), source("The room is open."),
                                    source("That report was mistaken.")], answer())


def test_same_line_and_original_indices():
    lines = [source("Unrelated sentence."), source(CLAIM + " Another account reports 14.")]
    result = dict(answer=CLAIM, evidence=[1], bindings=[dict(text=CLAIM, evidence=[1])])
    assert conflicts(QUESTION, lines, result)
    result["bindings"][0]["evidence"] = [0]
    assert not conflicts(QUESTION, lines, result)
    assert not conflicts(QUESTION, lines, {"answer": None})
