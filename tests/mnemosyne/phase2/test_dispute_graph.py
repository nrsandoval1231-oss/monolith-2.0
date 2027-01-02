import dispute_graph as graph


def lines(*texts, dates=None):
    dates = dates or ["2025-01-15"] * len(texts)
    return [{"text": text, "speaker": "Recorder", "date": day}
            for text, day in zip(texts, dates)]


def selected(source, index=0, count=1):
    text = source[index]["text"].split(". ")[0].rstrip(".") + "."
    return {"answer": text, "evidence": [index], "tokens": 0,
            "bindings": [{"text": text, "evidence": [index]}],
            "countTrace": {"count": count, "tokens": 0, "invalid": False}}


def test_same_line_reference_and_unrelated_reference(monkeypatch):
    q = "When did Cedar launch?"
    source = lines("Cedar launched on May 13, 2024. This claim was retracted.")
    monkeypatch.setattr(graph, "read_record", lambda q, ls: selected(ls))
    assert graph.read_graph(q, source)["answer"] is None
    source = lines("Cedar launched on May 13, 2024. Birch opened in June 2024. This claim was retracted.")
    assert graph.read_graph(q, source) == selected(source)


def test_cross_record_retraction_is_not_order_dependent(monkeypatch):
    q = "When did Cedar launch?"
    monkeypatch.setattr(graph, "read_record", lambda q, ls: selected(ls, next(
        i for i, line in enumerate(ls) if line["text"].startswith("Cedar launched"))))
    for source in (lines("Cedar launched on May 13, 2024.", "Cedar launch was retracted."),
                   lines("Cedar launch was retracted.", "Cedar launched on May 13, 2024.")):
        assert graph.read_graph(q, source)["answer"] is None


def test_named_reporter_must_match(monkeypatch):
    source = lines("Nora confirmed that Cedar launched on May 13, 2024.")
    monkeypatch.setattr(graph, "read_record", lambda q, ls: selected(ls))
    assert graph.read_graph("When did Mira confirm Cedar launched?", source)["answer"] is None
    assert graph.read_graph("When did Nora confirm Cedar launched?", source) == selected(source)


def test_restoration_requires_explicit_later_date(monkeypatch):
    source = lines("Cedar launch was retracted.", "Cedar launch was confirmed again on May 13, 2024.",
                   dates=["2025-01-14", "2025-01-15"])
    monkeypatch.setattr(graph, "read_record", lambda q, ls: selected(ls, 1))
    assert graph.read_graph("When did Cedar launch?", source)["answer"]
    source[0]["date"] = "2025-01-15"
    assert graph.read_graph("When did Cedar launch?", source)["answer"] is None


def test_unrelated_claim_and_trace(monkeypatch):
    source = lines("Cedar launched on May 13, 2024.", "Birch launch was retracted.")
    monkeypatch.setattr(graph, "read_record", lambda q, ls: selected(ls))
    assert graph.read_graph("When did Cedar launch?", source) == selected(source)
