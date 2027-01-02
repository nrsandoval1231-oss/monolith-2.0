from link_check import cases


def test_link_probes_have_unique_ids_and_balanced_expectations():
    rows = cases()
    assert len(rows) == len({r["id"] for r in rows}) == 21
    assert {r["kind"] for r in rows} == {
        "valid", "ambiguous", "invalidated", "negated", "speculative", "other_person", "direct"}
    assert sum(r["expected_answerable"] for r in rows) == 6


def test_link_probe_citations_are_in_range():
    for row in cases():
        citations = row["expected_citations"]
        assert bool(citations) == row["expected_answerable"]
        assert all(0 <= i < len(row["lines"]) for i in citations)
        assert len(row["lines"]) == (2 if row["kind"] == "direct" else 3)
        assert all(set(line) == {"text", "date", "speaker"} for line in row["lines"])
