"""Synthetic tests for independent identity verification."""
from identity_veto import _valid_declaration, read_veto


def lines(*texts, dates=None):
    return [{"text": text, "date": dates[i] if dates else "", "speaker": "user"}
            for i, text in enumerate(texts)]


IDENTITY = "The Aster project is also known as the Bracken project."
FACTS = ("Neri was the leader of the Bracken project.", "The Bracken project count was forty.")
QUESTION = "For the Aster project, give the leader and the count."
WITHDRAWAL = "Correction: the Aster project and the Bracken project are different projects. The identity claim was withdrawn."


def test_valid_identity_preserves_original_citations():
    result = read_veto(QUESTION, lines(IDENTITY, *FACTS))
    assert result["answer"]
    assert result["evidence"] == [0, 1, 2]
    assert [b["evidence"] for b in result["bindings"]] == [[0, 1], [0, 2]]


def test_withdrawal_blocks_even_when_retrieved_before_original():
    sources = lines(WITHDRAWAL, *FACTS, IDENTITY)
    result = read_veto(QUESTION, sources)
    assert result["answer"] is None
    assert result["evidence"] == []
    assert "countTrace" in result


def test_unrelated_correction_does_not_block():
    result = read_veto(QUESTION, lines(IDENTITY, *FACTS,
                       "Correction: the Cedar project and the Elm project are different projects."))
    assert result["answer"]


def test_dated_reinstatement_must_follow_withdrawal():
    sources = lines(IDENTITY, WITHDRAWAL, dates=["2025-02-01", "2025-01-01"])
    assert _valid_declaration(0, sources)
    sources[0]["date"] = "2024-12-01"
    assert not _valid_declaration(0, sources)
    sources[0]["date"] = "2025-01-01"
    assert not _valid_declaration(0, sources)


def test_missing_dates_do_not_resolve_conflict():
    assert not _valid_declaration(0, lines(IDENTITY, WITHDRAWAL))


def test_single_direct_answer_without_identity_link():
    result = read_veto("For the Aster project, give the count.",
                       lines("The Aster project count was forty."))
    assert result["answer"] and result["evidence"] == [0]
