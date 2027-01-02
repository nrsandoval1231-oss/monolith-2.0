"""Synthetic tests for clause-scoped identity verification."""
import pytest

from clause_verifier import validate_clauses

Q = "For the Aster project, give the leader and the count."
LINK = "The Aster project is also known as the Bracken project."
FACTS = ["Neri led the Bracken project.", "The Bracken project count was forty."]
TRACE = {"count": 2, "tokens": 0, "invalid": False}


def sources(texts, days=None):
    return [{"text": t, "date": f"2025-06-{days[i]:02d}" if days else "",
             "speaker": "user"} for i, t in enumerate(texts)]


def proposal():
    return {"answer": "; ".join(FACTS), "evidence": [0, 1, 2], "tokens": 0,
            "countTrace": TRACE,
            "bindings": [{"text": t, "evidence": [0, i]} for i, t in enumerate(FACTS, 1)]}


@pytest.mark.parametrize("link", [
    LINK,
    LINK + " If the merger completes, the Cedar venue opens.",
    LINK + " The Cedar venue may open tomorrow.",
    LINK + " The identity of Cedar and Elm was withdrawn.",
    LINK[:-1] + ", and if the merger completes, the Cedar venue opens.",
])
def test_independent_conditions_do_not_invalidate_link(link):
    result = proposal()
    assert validate_clauses(Q, sources([link, *FACTS]), result) is result


@pytest.mark.parametrize("link", [
    LINK[:-1] + " only if the merger completes.",
    "If the merger completes, " + LINK[0].lower() + LINK[1:],
    "It is rumored that the Aster project is also known as the Bracken project.",
    "It is false that the Aster project is also known as the Bracken project.",
    LINK + " The Aster project and the Bracken project are different projects.",
    LINK[:-1] + ", but the Aster project is not the Bracken project.",
    "The Aster project and the Bracken project may be identical.",
    "The manager of Aster is also known as Bracken.",
    "The Aster project has a manager who is called Bracken.",
])
def test_conditional_or_contradictory_identity_is_rejected(link):
    result = validate_clauses(Q, sources([link, *FACTS]), proposal())
    assert result["answer"] is None and result["countTrace"] == TRACE


def test_latest_declaration_required_even_with_reversed_retrieval():
    withdrawn = "The identity of Aster and Bracken was withdrawn."
    restored = "The identity of Aster and Bracken is confirmed again."
    old = sources([LINK, *FACTS, withdrawn, restored], [1, 2, 2, 3, 4])
    assert validate_clauses(Q, old, proposal())["answer"] is None
    result = proposal()
    result["evidence"][0] = 4
    for binding in result["bindings"]:
        binding["evidence"][0] = 4
    assert validate_clauses(Q, old, result) is result
    old[4]["date"] = old[3]["date"]
    assert validate_clauses(Q, old, result)["answer"] is None


def test_missing_proof_on_one_claim_and_unrelated_facts_are_rejected():
    result = proposal()
    result["bindings"][0]["evidence"] = [1]
    assert validate_clauses(Q, sources([LINK, *FACTS]), result)["answer"] is None
    wrong = sources([LINK.replace("Bracken", "Cedar"), *FACTS])
    assert validate_clauses(Q, wrong, proposal())["answer"] is None


def test_unrelated_update_in_later_source_does_not_revoke():
    source = sources([LINK, *FACTS, "The identity of Cedar and Elm was withdrawn."],
                     [1, 2, 2, 3])
    result = proposal()
    assert validate_clauses(Q, source, result) is result
