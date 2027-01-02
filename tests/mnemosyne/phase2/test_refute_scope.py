from refute_scope import accepts
from verb_reader import read_fallback


QUESTION = "Who designed the Copper Bridge?"
FACT = "Mira designed the Copper Bridge."


def proposal(extra=()):
    lines = [{"text": s} for s in (FACT, *extra)]
    return lines, read_fallback("verblex", QUESTION, lines)


def test_grounded_proposal_and_tampering():
    lines, result = proposal()
    assert result["answer"]
    assert accepts(QUESTION, lines, result)
    assert not accepts(QUESTION, lines, dict(result, evidence=[9]))
    assert not accepts("Who painted the Copper Bridge?", lines, result)
    assert not accepts(QUESTION, lines, dict(result, bindings=[]))


def test_implicit_conflicts_and_qualifications():
    for extra in (
        "A second record lists Rowan.",
        "The archive names Rowan instead.",
        "The report gives Rowan as the designer.",
        "That identification is uncertain.",
        "It was not Mira.",
        "Another source says Rowan.",
        "The name may be Rowan.",
    ):
        lines, result = proposal([extra])
        assert not accepts(QUESTION, lines, result), extra


def test_full_input_before_and_after_binding():
    lines = [{"text": "A second record lists Rowan."}, {"text": FACT}]
    result = read_fallback("verblex", QUESTION, lines)
    assert not accepts(QUESTION, lines, result)
    lines = [{"text": FACT + " The report lists Rowan."}]
    result = read_fallback("verblex", QUESTION, lines)
    assert not accepts(QUESTION, lines, result)


def test_unrelated_correction_and_corroboration():
    for extra in (
        "Correction: Silver Bridge opened in spring.",
        "A second record also lists Mira.",
        "The archive confirms Mira.",
    ):
        lines, result = proposal([extra])
        assert accepts(QUESTION, lines, result), extra


def test_reference_to_other_subject_is_not_automatically_safe():
    lines, result = proposal(["Silver Bridge was opened by Rowan, contrary to that report."])
    assert not accepts(QUESTION, lines, result)
