"""Synthetic checks of independent proof validation."""
from proof_veto import validate_proof

Q = "For the Aster project, give the leader and the count."
LINK = "The Aster project is also known as the Bracken project."
FACTS = ["Neri led the Bracken project.", "The Bracken project count was forty."]
DENIAL = "The Bracken project and the Aster project are different projects."
TRACE = {"count": 2, "tokens": 0, "invalid": False}


def lines(texts, days=None):
    return [{"text": text, "date": f"2025-03-{days[i]:02d}" if days else "",
             "speaker": "user"} for i, text in enumerate(texts)]


def proposal(link=0, facts=(1, 2)):
    bindings = [{"text": text, "evidence": sorted([link, i])}
                for text, i in zip(FACTS, facts)]
    return {"answer": "; ".join(FACTS), "evidence": sorted([link, *facts]),
            "bindings": bindings, "tokens": 0, "countTrace": TRACE}


def test_literal_facts_require_cited_identity_for_each_binding():
    result = proposal()
    sources = lines([LINK, *FACTS])
    assert validate_proof(Q, sources, result) is result
    result["bindings"][0]["evidence"] = [1]
    assert validate_proof(Q, sources, result)["answer"] is None


def test_reversed_order_same_paragraph_denial_blocks():
    sources = lines([LINK + " " + DENIAL, *FACTS])
    result = validate_proof(Q, sources, proposal())
    assert result["answer"] is None and result["countTrace"] == TRACE


def test_prose_retraction_and_same_day_conflict_block():
    correction = "The claim that Bracken was Aster was withdrawn."
    sources = lines([LINK, *FACTS, correction], [1, 2, 2, 3])
    assert validate_proof(Q, sources, proposal())["answer"] is None
    sources[3]["date"] = sources[0]["date"]
    assert validate_proof(Q, sources, proposal())["answer"] is None


def test_later_cited_restoration_and_unrelated_correction():
    restored = "The identity of Aster and Bracken is confirmed again."
    sources = lines([restored, *FACTS, DENIAL,
                     "The identity of Cedar and Elm was withdrawn."], [4, 2, 2, 3, 5])
    result = proposal()
    assert validate_proof(Q, sources, result) is result
    sources[0]["date"] = "2025-03-02"
    assert validate_proof(Q, sources, result)["answer"] is None


def test_uncited_restoration_cannot_repair_old_citation():
    sources = lines([LINK, *FACTS, DENIAL,
                     "The identity of Aster and Bracken is confirmed again."], [1, 2, 2, 3, 4])
    assert validate_proof(Q, sources, proposal())["answer"] is None


def test_unrelated_correction_and_missing_dates():
    sources = lines([LINK, *FACTS, "The identity of Cedar and Bracken was withdrawn."])
    result = proposal()
    assert validate_proof(Q, sources, result) is result
    sources.append({"text": "Bracken and Aster may be different.", "date": ""})
    assert validate_proof(Q, sources, result)["answer"] is None


def test_fabricated_fact_and_uncited_source_rejected():
    sources = lines([LINK, *FACTS])
    result = proposal()
    result["bindings"][0]["text"] = "Neri led the Cedar project."
    assert validate_proof(Q, sources, result)["answer"] is None
    result = proposal()
    result["evidence"] = [1, 2]
    assert validate_proof(Q, sources, result)["answer"] is None


def test_direct_fact_needs_no_alias():
    sources = lines(["The Aster project count was forty."])
    result = {"answer": sources[0]["text"], "evidence": [0], "tokens": 0, "countTrace": TRACE}
    assert validate_proof("For the Aster project, give the count.", sources, result) is result
