from request_context import normalize_requests


def test_explicit_topic_preserves_named_and_temporal_scope():
    q = "The topic is the Cedar program after 2022. Who led it? When did it open?"
    assert normalize_requests(q) == "For the Cedar program after 2022, Who led it? When did it open?"


def test_request_count_removed_only_when_it_matches():
    q = "I have two questions. Who led Cedar? When did Cedar open?"
    assert normalize_requests(q) == "Who led Cedar? When did Cedar open?"
    mismatch = "I have three questions. Who led Cedar? When did Cedar open?"
    assert normalize_requests(mismatch) == mismatch


def test_scoped_count_keeps_the_entire_topic():
    q = "I have two questions about the northern project before 2021. Who led it? Where did it open?"
    assert normalize_requests(q) == "For the northern project before 2021, Who led it? Where did it open?"


def test_semantic_constraints_are_preserved():
    q = "The topic is the plan that was not approved in 2020. Who reviewed it?"
    assert normalize_requests(q) == "For the plan that was not approved in 2020, Who reviewed it?"
    q = "I have two questions about the second review. Who led it? When did it end?"
    assert normalize_requests(q) == "For the second review, Who led it? When did it end?"


def test_ambiguous_or_nonintroductory_material_unchanged():
    for q in (
        "I have two questions about Cedar. First, who led it? Second, when did it open?",
        "The topic is Cedar, except for its second phase. Who led it?",
        "The topic is Cedar if its launch was approved. Who led it?",
        "I have two questions about whether Cedar was approved. Who led it?",
        "I have two questions. Who led Cedar? 2. When did Cedar open?",
        "The topic is Cedar. What happened? This is a separate assertion.",
        "Who led Cedar? When did Cedar open?",
    ):
        assert normalize_requests(q) == q