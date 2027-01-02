from interrogative import extract_requests


def test_topic_copula_and_scope():
    q = "The topic is the bridge before 2020. Who inspected it? When did it open?"
    assert extract_requests(q) == "For the bridge before 2020, Who inspected it? When did it open?"


def test_meta_language_varies_without_losing_order():
    q = "Please answer these questions. Where did Mara go? Who accompanied her?"
    assert extract_requests(q) == "Where did Mara go? Who accompanied her?"

def test_transparent_request_preamble_and_ellipsis():
    q = "I have two questions. Who inspected Cedar? When did it open?"
    assert extract_requests(q) == "Who inspected Cedar? When did it open?"
    q = "These questions concern the northern project after 2021. Who led it? Where did it open?"
    assert extract_requests(q) == "For the northern project after 2021, Who led it? Where did it open?"


def test_explicit_negative_and_ordinal_scope_preserved():
    q = "The topic is the second plan that was not approved. Who reviewed it?"
    assert extract_requests(q) == "For the second plan that was not approved, Who reviewed it?"


def test_unknown_or_qualified_preambles_are_not_discarded():
    for q in (
        "I have three questions. Who led Cedar? When did it open?",
        "Only answer questions about Cedar. Who led it?",
        "Please answer questions in reverse order. Who led Cedar? When did it open?",
        "Cedar was not approved. Who reviewed it?",
        "I have two questions. First, who led Cedar? Second, when did it open?",
        "The topic is Cedar if the launch was approved. Who led it?",
        "Who led Cedar? When did it open?",
    ):
        assert extract_requests(q) == q

def test_subject_ellipsis_requires_an_explicit_unambiguous_subject():
    q = "When did Cedar open? Who ran it?"
    assert extract_requests(q) == "For Cedar, When did Cedar open? Who ran it?"
    ambiguous = "When did Cedar replace Birch? Who ran it?"
    assert extract_requests(ambiguous) == ambiguous
