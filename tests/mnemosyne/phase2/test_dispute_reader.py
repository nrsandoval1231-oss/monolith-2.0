from dispute_reader import read_dispute


def test_blanket_vs_scoped_named_withdrawal():
    lines = [{"text": "Mara confirmed: Ada hired Birch."},
             {"text": "The meeting ended."},
             {"text": "Cedar's claim was withdrawn."}]
    q = "Who hired Birch?"
    assert read_dispute(q, lines, scoped=False)["answer"] is None
    out = read_dispute(q, lines, scoped=True)
    assert out["answer"] == lines[0]["text"]
    assert out["bindings"][0]["evidence"] == [0]


def test_generic_withdrawal_after_neutral_is_not_dropped():
    lines = [{"text": "Mara confirmed: Ada hired Birch."},
             {"text": "The meeting ended."},
             {"text": "This claim was withdrawn."}]
    for scoped in (False, True):
        assert read_dispute("Who hired Birch?", lines, scoped=scoped)["answer"] is None
        assert read_dispute("Who hired Birch?", list(reversed(lines)), scoped=scoped)["answer"] is None


def test_reinstatement_requires_explicit_owner_and_time_not_retrieval_order():
    lines = [{"text": "Mara confirmed: Ada hired Birch.", "date": "2021-01-01"},
             {"text": "Mara's claim was withdrawn.", "date": "2021-01-02"},
             {"text": "Mara's claim was reinstated.", "date": "2021-01-03"}]
    for ordered in (lines, [lines[2], lines[0], lines[1]]):
        out = read_dispute("Who hired Birch?", ordered)
        assert out["answer"] == lines[0]["text"]
        assert ordered[out["evidence"][0]] == lines[0]
        assert read_dispute("Who hired Birch?", ordered, scoped=False)["answer"] is None
    lines[2]["date"] = "2021-01-01"
    assert read_dispute("Who hired Birch?", lines)["answer"] is None
    del lines[2]["date"]
    assert read_dispute("Who hired Birch?", lines)["answer"] is None


def test_other_owner_cannot_reinstate():
    lines = [{"text": "Mara confirmed: Ada hired Birch.", "date": "2021-01-01"},
             {"text": "Mara's claim was withdrawn.", "date": "2021-01-02"},
             {"text": "Cedar's claim was reinstated.", "date": "2021-01-03"}]
    assert read_dispute("Who hired Birch?", lines)["answer"] is None


def test_negative_reporters_never_assert():
    for line in ("Nobody confirmed: Ada hired Birch.",
                 "No one confirmed that Ada hired Birch.",
                 "Neither confirmed that Ada hired Birch."):
        for scoped in (False, True):
            assert read_dispute("Who hired Birch?", [{"text": line}], scoped=scoped)["answer"] is None

def test_distinct_document_and_explicit_status_dates():
    lines = [{"text": "The audit report confirmed: Ada hired Birch."},
             {"text": "The weather report was withdrawn."}]
    assert read_dispute("Who hired Birch?", lines)["evidence"] == [0]
    assert read_dispute("Who hired Birch?", lines, scoped=False)["answer"] is None
    lines = [{"text": "Mara confirmed: Ada hired Birch."},
             {"text": "Mara's claim was reinstated on 2021-01-03."},
             {"text": "Mara's claim was withdrawn on 2021-01-02."}]
    assert read_dispute("Who hired Birch?", lines)["evidence"] == [0]


def test_ambiguous_multiple_claims_by_same_owner_cannot_restore():
    lines = [{"text": "Mara confirmed: Ada hired Birch."},
             {"text": "Mara confirmed: Cedar opened the gate."},
             {"text": "Mara's claim was withdrawn on 2021-01-02."},
             {"text": "Mara's claim was reinstated on 2021-01-03."}]
    assert read_dispute("Who hired Birch?", lines)["answer"] is None


def test_unparsed_retraction_remains_a_blocker():
    lines = [{"text": "Mara confirmed: Ada hired Birch."},
             {"text": "Mara withdrew her earlier statement."}]
    assert read_dispute("Who hired Birch?", lines)["answer"] is None
