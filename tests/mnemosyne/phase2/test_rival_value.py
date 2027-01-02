from rival_value import conflicts
from verb_reader import read_fallback


def check(question, *texts):
    lines = [{"text": text} for text in texts]
    result = read_fallback("verblex", question, lines[:1])
    assert result["answer"]
    return conflicts(question, lines, result)


def test_who_values_and_passive():
    q = "Who painted the Lilac bowl?"
    a = "Ada painted the Lilac bowl."
    assert check(q, a, "Bea painted the Lilac bowl.")
    assert check(q, a, "The Lilac bowl was painted by Bea.")
    assert check(q, a, "The Lilac bowl was not painted by Ada.")
    assert not check(q, a, "The Lilac bowl was painted by Ada.")
    assert not check(q, a, "Bea painted the Violet bowl.")
    assert not check(q, a, "The Violet bowl was not painted by Ada.")


def test_location_and_object_values():
    assert check("Where is the Lilac bowl stored?", "The Lilac bowl is stored in Rome.",
                 "The Lilac bowl is stored in Paris.")
    assert not check("Where is the Lilac bowl stored?", "The Lilac bowl is stored in Rome.",
                     "The vase is stored in Paris.")
    assert check("What does the Lilac bowl hold?", "The Lilac bowl holds sand.", "The Lilac bowl holds water.")
    assert not check("What does the Lilac bowl hold?", "The Lilac bowl holds sand.", "The vase holds water.")


def test_unparsed_and_nonassertions():
    assert not conflicts("Unrecognized request", [{"text": "Something else."}],
                         {"answer": "supported", "bindings": [{"text": "Something else."}]})
    assert not check("Who painted the bowl?", "Ada painted the bowl.",
                     "Bea might have painted the bowl.")
    assert not conflicts("Who?", [], {"answer": None})


def test_full_input_and_pair():
    q = "Who painted the bowl? What does the Lilac bowl hold?"
    lines = [{"text": s} for s in ("Ada painted the bowl.", "The Lilac bowl holds sand.",
                                     "The vase holds water.", "The Lilac bowl holds water.")]
    result = read_fallback("verblex", q, lines[:2])
    assert result["answer"]
    assert conflicts(q, lines, result)
    assert not conflicts(q, lines[:3], result)

def test_explicit_followup_reports():
    q = "Who painted the bowl?"
    a = "Ada painted the bowl."
    assert check(q, a, "A second record gives Bea for that same detail.")
    assert not check(q, a, "A second record gives Ada for that same detail.")
    assert check(q, a, "The author explicitly denied that detail.")
    assert not check(q, a, "The author denied a different detail.")
    assert check(q, a, "The second report states that Bea painted the bowl.")

def test_event_denial_without_actor():
    assert check("Who painted the bowl?", "Ada painted the bowl.",
                 "The bowl was not painted.")
    assert not check("Who painted the bowl?", "Ada painted the bowl.",
                     "The vase was not painted.")
