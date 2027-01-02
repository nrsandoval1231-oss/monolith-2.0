from record_probes import cases


def test_manifest_has_eight_matched_pairs():
    rows = cases()
    assert len(rows) == 16 and rows == cases()
    assert len({r["name"] for r in rows}) == 16
    for pos, neg in zip(rows[::2], rows[1::2]):
        assert pos["question"] == neg["question"]
        assert pos["valid"] and pos["expected"] == [0]
        assert not neg["valid"] and neg["expected"] == []


def test_source_lines_are_individual_attributable_sentences():
    for row in cases():
        assert row["question"].endswith("?")
        for line in row["lines"]:
            assert set(line) == {"text", "speaker", "date"}
            assert line["text"].endswith(".") and line["text"].count(".") == 1
