from typed_paths import read_typed


def lines(*texts):
    return [{"text": text, "date": "", "speaker": ""} for text in texts]


def test_typed_chain_keeps_literal_provenance():
    sources = lines("The Vela facility is also known as the Lynx facility.",
                    "The Lynx facility is also known as the Orion facility.",
                    "The Orion facility count was forty in 2020.")
    result = read_typed("For the Vela facility in 2020, give the count.", sources)
    assert result["answer"] == sources[2]["text"]
    assert result["evidence"] == [0, 1, 2]
    assert result["bindings"] == [{"text": sources[2]["text"], "evidence": [0, 1, 2]}]


def test_class_mismatch_cannot_bridge():
    result = read_typed("For the Vela facility in 2020, give the count.",
                        lines("The Vela facility is also known as the Lynx project.",
                              "The Lynx project count was forty in 2020."))
    assert result["answer"] is None


def test_conflicting_class_in_chain_cannot_bridge():
    result = read_typed("For the Vela facility in 2020, give the count.",
                        lines("The Vela facility is also known as the Lynx facility.",
                              "The Lynx project is also known as the Orion project.",
                              "The Orion project count was forty in 2020."))
    assert result["answer"] is None


def test_denial_and_uncertainty_block_positive_declaration():
    for denial in ("The Vela facility is not also known as the Lynx facility.",
                   "The Vela facility might be the Lynx facility."):
        result = read_typed("For the Vela facility in 2020, give the count.",
                            lines("The Vela facility is also known as the Lynx facility.",
                                  denial, "The Lynx facility count was forty in 2020."))
        assert result["answer"] is None


def test_no_class_inference_from_shared_class():
    result = read_typed("For the Vela facility in 2020, give the count.",
                        lines("The Lynx facility count was forty in 2020."))
    assert result["answer"] is None


def test_direct_name_with_wrong_class_is_rejected():
    result = read_typed("For the Vela facility in 2020, give the count.",
                        lines("The Vela project count was forty in 2020."))
    assert result["answer"] is None
    assert result["evidence"] == []
