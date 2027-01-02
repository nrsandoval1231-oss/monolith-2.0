from lineage_reader import read_lineage


def test_exact_turn_vs_approximate_date_speaker():
    lines = [{"text": "Mara confirmed: Ada hired Birch.", "turn": 8,
              "date": "2021-05-12", "speaker": "Mara"},
             {"text": "The meeting ended.", "turn": 8,
              "date": "2021-05-12", "speaker": "Mara"},
             {"text": "This claim was withdrawn.", "turn": 9,
              "date": "2021-05-12", "speaker": "Mara"}]
    q = "Who hired Birch?"
    assert read_lineage(q, lines, grouped=True)["evidence"] == [0]
    assert read_lineage(q, lines, grouped=False)["answer"] is None
    assert read_lineage(q, lines, grouped=True, strict=True)["answer"] is None


def test_delayed_same_turn_and_missing_group_are_not_ignored():
    lines = [{"text": "Mara confirmed: Ada hired Birch.", "turn": 7},
             {"text": "The meeting ended.", "turn": 7},
             {"text": "This claim was withdrawn.", "turn": 7}]
    assert read_lineage("Who hired Birch?", lines)["answer"] is None
    del lines[2]["turn"]
    assert read_lineage("Who hired Birch?", lines)["answer"] is None
    assert read_lineage("Who hired Birch?", list(reversed(lines)))["answer"] is None


def test_unrelated_booking_does_not_withdraw_interaction():
    lines = [{"text": "Mara confirmed: Ada met Birch.", "turn": 3},
             {"text": "The booking was withdrawn.", "turn": 3}]
    out = read_lineage("Who met Birch?", lines, strict=True)
    assert out["answer"] == lines[0]["text"]
    assert out["bindings"][0]["evidence"] == [0]
    lines[0]["text"] = "Mara confirmed: Ada booked Birch."
    assert read_lineage("Who booked Birch?", lines, strict=True)["answer"] is None


def test_explicit_reinstatement_and_negated_reinstatement():
    lines = [{"text": "Mara confirmed: Ada hired Birch.", "turn": 1},
             {"text": "Mara's claim was withdrawn.", "turn": 1, "date": "2021-05-12"},
             {"text": "Mara's claim was reinstated.", "turn": 1, "date": "2021-05-13"}]
    assert read_lineage("Who hired Birch?", lines)["evidence"] == [0]
    lines[2]["text"] = "Mara's claim was not reinstated."
    assert read_lineage("Who hired Birch?", lines)["answer"] is None
    lines[2]["text"] = "Mara's claim was reinstated but later withdrawn."
    assert read_lineage("Who hired Birch?", lines)["answer"] is None


def test_explicit_cycle_and_conflicting_later_status():
    lines = [{"text": "Mara confirmed: Ada hired Birch.", "turn": 1},
             {"text": "This claim was withdrawn and later reinstated.", "turn": 1}]
    assert read_lineage("Who hired Birch?", lines)["evidence"] == [0]
    lines.append({"text": "This claim was withdrawn.", "turn": 1})
    assert read_lineage("Who hired Birch?", lines)["answer"] is None


def test_named_source_and_negative_reporters():
    lines = [{"text": "Mara confirmed: Ada hired Birch.", "turn": 1},
             {"text": "Cedar's claim was withdrawn.", "turn": 1}]
    assert read_lineage("Who hired Birch?", lines, strict=True)["evidence"] == [0]
    lines[1]["text"] = "Mara's claim was withdrawn."
    lines[1]["turn"] = 99
    assert read_lineage("Who hired Birch?", lines)["answer"] is None
    for phrase in ("Nobody confirmed: Ada hired Birch.",
                   "No one has ever confirmed that Ada hired Birch."):
        assert read_lineage("Who hired Birch?", [{"text": phrase}])["answer"] is None


def test_status_and_source_in_same_literal_line():
    lines = [{"text": "Mara confirmed: Ada hired Birch. This claim was withdrawn.", "turn": 4}]
    assert read_lineage("Who hired Birch?", lines)["answer"] is None
