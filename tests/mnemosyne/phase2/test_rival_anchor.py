from rival_anchor import conflicts


def result(*claims):
    return {"answer": "; ".join(claims), "bindings": [
        {"text": c, "evidence": [0]} for c in claims]}


def check(texts, *claims):
    return conflicts("What is the detail?", [{"text": t} for t in texts], result(*claims))


def test_alternate_source_and_direct_value():
    claim = "The vessel is blue."
    assert check([claim, "The survey reports that the vessel is green."], claim)
    assert check([claim + " The vessel is red."], claim)
    assert check(["The vessel costs 12.", "The ledger confirms that the vessel costs 17."],
                 "The vessel costs 12.")


def test_local_denial_and_embedded_mistake():
    claim = "The vessel is blue."
    assert check([claim + " It was not blue."], claim)
    assert check([claim, "That statement is incorrect."], claim)
    assert check([claim + " The register is intact. The claim that the vessel is blue is false."], claim)
    assert check([claim, "It was mistakenly reported that the vessel is blue."], claim)


def test_neutral_unrelated_agreeing_and_unparseable():
    claim = "The vessel is blue."
    for extra in ["The survey reports that the vessel is blue.",
                  "The vessel is blue with a white stripe.",
                  "The other vessel is green.", "The register is wrong.",
                  "The vessel may be green.", "It is unclear how the register works.",
                  "The register contains a correction field.", "Unstructured words"]:
        assert not check([claim, extra], claim), extra


def test_each_binding_checked_and_abstention_preserved():
    a, b = "The vessel is blue.", "The cargo weighs 12."
    assert check([a, b, "The cargo weighs 14."], a, b)
    assert not conflicts("", [{"text": "The vessel is green."}], {"answer": None})
    assert not check(["Unstructured words"], "Unstructured words")
