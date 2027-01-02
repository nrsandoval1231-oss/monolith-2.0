from request_frames import split_requests


def test_explicit_questions_and_shared_scope():
    assert split_requests("For the Cedar project, who owns the budget and when is the review?") == [
        "For the Cedar project, who owns the budget?",
        "For the Cedar project, when is the review?",
    ]
    assert split_requests("Regarding the Cedar project. Who owns it? When is the review?") == [
        "Regarding the Cedar project, Who owns it?",
        "Regarding the Cedar project, When is the review?",
    ]


def test_coordinated_and_parallel_properties():
    assert split_requests("Who approved Cedar and when did the review happen?") == [
        "Who approved Cedar?", "when did the review happen?",
    ]
    assert split_requests("What are the cost and the capacity of Cedar?") == [
        "What are the cost of Cedar?", "What are the capacity of Cedar?",
    ]
    assert split_requests("What is the start date and end date for Cedar?") == [
        "What is the start date for Cedar?", "What is the end date for Cedar?",
    ]
    assert split_requests("For Cedar, when and where did the review happen?") == [
        "For Cedar, when did the review happen?", "For Cedar, where did the review happen?",
    ]


def test_preserves_single_and_ambiguous_requests():
    for question in [
        "Who owns research and development?",
        "What is the difference between cost and capacity?",
        "Did Cedar launch or was it delayed?",
        "Who said what about Cedar?",
        "Who knows when Cedar launched and where it went?",
        "What did the author mean by \"when and where\"?",
        "Who owns Cedar? Who manages it?",
        "Who owns Cedar? When is review? Where is launch?",
        "What are the costs and benefits of Cedar?",
        "",
    ]:
        assert split_requests(question) == [question]
