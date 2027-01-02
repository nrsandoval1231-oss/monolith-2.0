import pytest

from prefix_rules import split_intro


@pytest.mark.parametrize("prefix", [
    "I have some notes available. ", "For context, I have a few records handy. ",
    "I'm trying to understand. ", "I'd prefer a concise answer. ",
    "I have a question: ", "Well, ", "For context, ",
    "Could you tell me ", "I need to know ", "Please answer in bullet points. ",
    "Thanks! Please answer briefly. ",
])
def test_nonsemantic_prefixes(prefix):
    q = "What was Cedar's budget before June 2024?"
    assert split_intro(prefix + q) == q


@pytest.mark.parametrize("prefix", [
    "I have notes from Alice. ", "I have records for 2024. ",
    "I need to know only confirmed facts. ", "Please exclude estimates. ",
    "Answer only if the grant cleared. ", "Please include citations. ",
    "I was told Cedar's budget changed. ", "The original figure was withdrawn. ",
    "I prefer answers with sources. ", "According to the audit, ",
    "I have a question about the grant. ", "Please provide the owner too. ",
    "Do not use forecasts. ", "If the grant cleared, ",
])
def test_substantive_prefixes_are_preserved(prefix):
    text = prefix + "What was Cedar's budget?"
    assert split_intro(text) == text


def test_scopes_and_additional_requests_survive():
    q = "If the grant cleared, what was Cedar's budget? Please include sources."
    assert split_intro("I have a question. " + q) == q
    q = "For Cedar in 2024, who approved the budget excluding grants?"
    assert split_intro("Please answer briefly. " + q) == q
    q = "What was Cedar's budget? Also give the approval date."
    assert split_intro("I have some records. " + q) == q


def test_no_question_or_unrecognized_prefix_is_unchanged():
    for text in ("I have some notes.", "Please answer briefly.",
                 "I need to know whether Cedar approved it.",
                 "I have a question. Cedar approved it."):
        assert split_intro(text) == text
