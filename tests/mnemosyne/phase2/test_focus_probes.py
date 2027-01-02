from focus_probes import cases


def test_focus_pairs_have_opposite_labels_and_complete_source_indices():
    rows = cases()
    assert len(rows) == 16 and rows == cases()
    assert len({r["name"] for r in rows}) == 16
    for positive, negative in zip(rows[::2], rows[1::2]):
        assert positive["question"] == negative["question"]
        assert positive["valid"] and not negative["valid"]
        assert positive["expected"] == [0] and negative["expected"] == []
    for row in rows:
        assert all(set(line) == {"text", "speaker", "date"} for line in row["lines"])
        assert all(line["text"].endswith(".") and line["text"].count(".") == 1
                   for line in row["lines"])
        assert all(0 <= i < len(row["lines"]) for i in row["expected"])


def test_retraction_and_scheduling_are_explicit():
    rows = {r["name"]: r for r in cases()}
    assert rows["same_day_active"]["lines"][0] == rows["same_day_retracted"]["lines"][0]
    assert "retracted" in rows["same_day_retracted"]["lines"][1]["text"]
    assert "scheduled" in rows["real_scheduling"]["lines"][0]["text"]
    assert "might" in rows["hypothetical_scheduling"]["lines"][0]["text"]
