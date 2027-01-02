import pytest

from venue_intro import strip_intro


@pytest.mark.parametrize("intro", [
    "Please answer briefly.", "Thank you! Please respond in JSON.",
    "Could you answer the following question?", "Please answer this question.",
    "Use bullet points.", "I have a question. Please answer in one sentence.",
])
def test_standalone_intro_before_question(intro):
    question = "What was Cedar's budget before June 2024?"
    assert strip_intro(intro + " " + question) == question


def test_scopes_conditions_and_negation_are_preserved():
    for question in ("For Cedar, what was the budget in 2024?",
                     "If the grant cleared, what was the budget?",
                     "What was Cedar's budget excluding the grant?",
                     "Who did not approve Cedar's budget?"):
        assert strip_intro("Please answer briefly. " + question) == question


@pytest.mark.parametrize("instruction", [
    "Use only records from 2024.", "Please include sources.",
    "Do not include forecasts.", "Answer only if the grant cleared.",
    "Please answer in JSON with citations.", "Tell me the budget as well.",
    "The earlier figure was retracted.", "Assume the grant was denied.",
])
def test_semantic_instructions_are_not_removed(instruction):
    text = "Please answer briefly. " + instruction + " What was Cedar's budget?"
    assert strip_intro(text) == text


def test_no_explicit_question_and_trailing_instructions_unchanged():
    assert strip_intro("Please answer briefly.") == "Please answer briefly."
    text = "What was Cedar's budget? Please include sources."
    assert strip_intro(text) == text
    assert strip_intro("Please answer briefly. " + text) == text
