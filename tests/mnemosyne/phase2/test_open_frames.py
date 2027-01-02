from unittest.mock import patch

import pytest

from open_frames import read_open


def lines(*texts):
    return [{"text": t, "date": "", "speaker": ""} for t in texts]


@pytest.mark.parametrize("mode", ["openfixed", "openframe"])
def test_unknown_predicate_direction_and_literal_evidence(mode):
    source = lines("Nora lacquered the gate.", "The gate lacquered Nora.")
    result = read_open(mode, "Who lacquered the gate?", source)
    assert result["answer"] == source[0]["text"]
    assert result["evidence"] == [0]
    assert result["bindings"] == [{"text": source[0]["text"], "evidence": [0]}]
    assert result["countTrace"] == {"count": 1, "tokens": 0, "invalid": False}


def test_object_gap_rejects_reversed_arguments():
    result = read_open("openframe", "What did Nora lacquer?",
                       lines("The gate lacquered Nora.", "Nora lacquered the gate."))
    assert result["evidence"] == [1]


def test_shared_scope_and_two_distinct_clauses():
    result = read_open("openframe", "For Cedar, provide the color and the weight.",
                       lines("Cedar's color is amber; Cedar's weight is nine kilograms."))
    assert result["countTrace"]["count"] == 2
    assert result["evidence"] == [0]
    assert len(result["bindings"]) == 2


def test_scoped_pronoun_expansion():
    result = read_open("openframe", "For Cedar, who lacquered it and when did it launch?",
                       lines("Nora lacquered Cedar.", "Cedar launched on Monday."))
    assert result["evidence"] == [0, 1]
    assert result["countTrace"]["count"] == 2


def test_unknown_predicates_in_one_line_keep_literal_clauses():
    result = read_open("openframe", "Who lacquered the gate and who varnished the desk?",
                       lines("Nora lacquered the gate and Mira varnished the desk."))
    assert result["evidence"] == [0]
    assert [b["text"] for b in result["bindings"]] == [
        "Nora lacquered the gate", "Mira varnished the desk.",
    ]


def test_time_and_place_are_not_interchangeable():
    source = lines("Cedar launched at noon.", "Cedar launched in Oslo.")
    assert read_open("openframe", "When did Cedar launch?", source)["evidence"] == [0]
    assert read_open("openframe", "Where did Cedar launch?", source)["evidence"] == [1]


def test_missing_negative_ambiguous_and_duplicate_claims_abstain():
    for source in [lines("Nora never lacquered the gate."),
                   lines("Nora lacquered the gate.", "Mira lacquered the gate.")]:
        assert read_open("openframe", "Who lacquered the gate?", source)["answer"] is None
    result = read_open("openframe", "For Cedar, provide the color and the weight.",
                       lines("Cedar's color is amber.", "Cedar's color is amber."))
    assert result["answer"] is None


def test_no_network_and_unknown_mode():
    with patch("count_reader._post", side_effect=AssertionError("network")):
        assert read_open("openframe", "Who lacquered the gate?",
                         lines("Nora lacquered the gate."))["tokens"] == 0
    with pytest.raises(ValueError):
        read_open("other", "question", [])
