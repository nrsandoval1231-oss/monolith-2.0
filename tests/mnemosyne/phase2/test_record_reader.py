from record_reader import read_record, _year_overlap


def test_affirmed_report_preserves_attribution_and_indices():
    lines = [{"text": "Unrelated notes."}, {"text": "Mara confirmed: Birch hired Ada."}]
    out = read_record("Who hired Ada?", lines)
    assert out["answer"] == lines[1]["text"]
    assert out["bindings"] == [{"text": lines[1]["text"], "evidence": [1]}]
    assert out["evidence"] == [1]
    assert out["countTrace"]["count"] == 1
    assert read_record("Who hired Ada?", lines, reports=False)["answer"] is None


def test_report_modality_and_ambiguity_are_not_affirmations():
    for line in ("Mara did not confirm: Birch hired Ada.",
                 "Mara denied that Birch hired Ada.",
                 "Mara confirmed: Birch might have hired Ada.",
                 "Mara confirmed: Birch hired Ada, or Cedar hired Ada."):
        assert read_record("Who hired Ada?", [{"text": line}])["answer"] is None
    lines = [{"text": "Mara confirmed: Birch hired Ada."},
             {"text": "Cedar confirmed: Elm hired Ada."}]
    assert read_record("Who hired Ada?", lines)["answer"] is None


def test_year_and_day_overlap_in_both_directions():
    q = "Who hired Birch on 2021-05-13?"
    lines = [{"text": "Ada hired Birch on 2021-05-13."},
             {"text": "Ada did not hire Birch in 2021."}]
    assert read_record(q, lines)["answer"] is None
    assert read_record(q, lines, calendar=False)["answer"] is not None
    reverse = [{"text": "Ada hired Birch in 2021."},
               {"text": "Ada did not hire Birch on 2021-05-13."}]
    assert read_record("Who hired Birch in 2021?", reverse)["answer"] is None


def test_exact_nonoverlap_remains_available():
    lines = [{"text": "Ada hired Birch on 2021-05-13."},
             {"text": "Ada did not hire Birch on 2021-05-14."}]
    assert read_record("Who hired Birch on 2021-05-13?", lines)["evidence"] == [0]
    assert not _year_overlap("2021-05-13", "2021-05-14")


def test_report_and_calendar_flags_are_independent():
    lines = [{"text": "Mara confirmed: Ada hired Birch on 2021-05-13."},
             {"text": "Ada did not hire Birch in 2021."}]
    q = "Who hired Birch on 2021-05-13?"
    assert read_record(q, lines, reports=True, calendar=True)["answer"] is None
    assert read_record(q, lines, reports=True, calendar=False)["evidence"] == [0]
    assert read_record(q, lines, reports=False, calendar=False)["answer"] is None


def test_report_request_is_not_rewritten_as_an_event_request():
    lines = [{"text": "Mara confirmed: Birch hired Ada."}]
    result = read_record("Who confirmed that Birch hired Ada?", lines)
    assert result.get("answer") in (None, lines[0]["text"])


def test_explicit_document_attribution_preserved():
    from record_reader import _report_body
    assert _report_body("The official ledger confirms: Ada joined Birch.") == "Ada joined Birch."
    assert _report_body("The unverified ledger confirms: Ada joined Birch.") is None
    assert _report_body("The official ledger confirms: Ada joined Birch or Cedar.") is None
