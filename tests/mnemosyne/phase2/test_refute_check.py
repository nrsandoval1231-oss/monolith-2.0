from refute_check import accepts
from verb_reader import read_fallback


def check(question, *texts):
    lines = [{"text": text} for text in texts]
    result = read_fallback("verblex", question, lines[:1] if question.count("?") == 1 else lines)
    assert result["answer"], result
    return accepts(question, lines, result)


def test_supported_pair_and_corroboration():
    q = "Who painted the Amber bowl? Where is the Amber bowl stored?"
    a = "Ada painted the Amber bowl."
    b = "The Amber bowl is stored in Rome."
    assert check(q, a, b, a, b)
    assert check(q, a, b, "The Amber bowl was painted by Ada.",
                 "Bea painted the Silver bowl.", "The Silver bowl is not stored in Rome.")


def test_competing_role_and_passive_denial():
    q = "Who painted the Amber bowl?"
    a = "Ada painted the Amber bowl."
    assert not check(q, a, "The Amber bowl was painted by Bea.")
    assert not check(q, a, "The Amber bowl was not painted by Ada.")


def test_implicit_alternative_and_denial():
    q = "Where is the Amber bowl stored?"
    a = "The Amber bowl is stored in Rome."
    assert not check(q, a, "A second record gives Paris for that detail.")
    assert not check(q, a, "The author denied that detail.")
    assert check(q, a, "A second record gives Rome for that detail.")


def test_citation_and_answer_tampering():
    q = "Who painted the Amber bowl?"
    lines = [{"text": "Ada painted the Amber bowl."}]
    r = read_fallback("verblex", q, lines)
    r["bindings"][0]["evidence"] = [4]
    assert not accepts(q, lines, r)
    r["bindings"][0]["evidence"] = [0]
    r["answer"] = "Bea painted the Amber bowl."
    assert not accepts(q, lines, r)

