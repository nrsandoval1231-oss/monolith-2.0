import pytest

from polarity import read_guarded


def lines(*texts):
    return [{"text": text, "date": "", "speaker": ""} for text in texts]


@pytest.mark.parametrize("negative", [
    "Nora did not lacquer the gate.", "Nora didn't lacquer the gate.",
    "Nora never lacquered the gate.",
])
def test_matching_negative_vetoes(negative):
    result = read_guarded("Who lacquered the gate?",
                          lines("Nora lacquered the gate.", negative))
    assert result == {"answer": None, "evidence": [], "tokens": 0,
                      "countTrace": {"count": 1, "tokens": 0, "invalid": False}}


def test_other_entity_object_and_time_do_not_veto():
    source = lines("Nora lacquered the gate on Monday.",
                   "Mira did not lacquer the gate on Monday.",
                   "Nora did not lacquer the desk on Monday.",
                   "Nora did not lacquer the gate on Tuesday.")
    assert read_guarded("Who lacquered the gate on Monday?", source)["evidence"] == [0]


def test_two_claims_one_contradiction_abstains():
    source = lines("Nora lacquered the gate.", "Mira varnished the desk.",
                   "Mira did not varnish the desk.")
    result = read_guarded("Who lacquered the gate and who varnished the desk?", source)
    assert result["answer"] is None
    assert result["countTrace"]["count"] == 2


def test_modal_contradiction_and_unrelated_modal():
    source = lines("Nora can lacquer the gate.", "Nora can't lacquer the gate.")
    from polarity import _proposition
    assert _proposition(source[0]["text"])[0] == _proposition(source[1]["text"])[0]
    assert _proposition("Nora will lacquer the gate.")[0] != _proposition(source[1]["text"])[0]


def test_no_support_stays_abstention():
    result = read_guarded("Who lacquered the gate?", lines("Nora did not lacquer the gate."))
    assert result["answer"] is None
