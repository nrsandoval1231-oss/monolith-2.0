from evidence_tail import conflicts


def check(question, claim, text, other=()):
    result = {"answer": claim, "bindings": [{"text": claim, "evidence": [0]}]}
    return conflicts(question, [{"text": text}, *({"text": s} for s in other)], result)


def test_attributed_rivals():
    q, claim = "What does the cargo weigh?", "The cargo weighs 12."
    for tail in ["Another account gives 14 for the cargo weight.",
                 "The ledger lists the cargo as 14.",
                 "A second record records 14 for the cargo.",
                 "Another account reports 14.",
                 "Another account lists 12 or 14.",
                 "The other record lists 14 and 16 for the cargo."]:
        assert check(q, claim, claim + " " + tail), tail


def test_agreement_unrelated_and_uncertainty():
    q, claim = "What does the cargo weigh?", "The cargo weighs 12."
    for tail in ["Another account gives 12 for the cargo weight.",
                 "The ledger lists the vessel as 14.",
                 "Another account reports 14 for the vessel.",
                 "Another account may report 14.",
                 "The register contains several entries.",
                 "Another account lists a meeting.",
                 "Unstructured words."]:
        assert not check(q, claim, claim + " " + tail), tail


def test_named_role_and_direct_alternative():
    q, claim = "Who owns the vessel?", "Mara owns the vessel."
    assert check(q, claim, claim + " The other record lists Tessa for the vessel.")
    assert check(q, claim, claim + " Tessa owns the vessel.")
    assert not check(q, claim, claim + " Mara owns the vessel.")
    assert not check(q, claim, claim + " Tessa owns the cargo.")


def test_only_immediate_same_cited_text():
    q, claim = "What does the cargo weigh?", "The cargo weighs 12."
    assert not check(q, claim, claim, ["Another account reports 14."])
    assert not check(q, claim, claim + " The register is open. Another account reports 14.")
    assert not check(q, claim, "Another account reports 14. " + claim)
    assert not conflicts(q, [], {"answer": None})
