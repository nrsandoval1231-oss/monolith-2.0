from contrast_roles import read_contrast


def lines(*texts):
    return [{"text": t, "date": "", "speaker": ""} for t in texts]


def deps(parts):
    return dict(requests_fn=lambda q: parts, affinity_fn=lambda p, c: .9,
                conflicts_fn=lambda p, c: False,
                event_years_fn=lambda c: {"2021"} if "2021" in c else set())


def test_distinguishes_numeric_roles_and_preserves_sources():
    parts = ["What was Cedar's budget in 2021?", "What was Cedar's capacity in 2021?"]
    source = lines("Cedar's capacity was 40 seats in 2021.",
                   "Cedar's budget was 80 dollars in 2021.")
    result = read_contrast("question", source, **deps(parts))
    assert result["evidence"] == [0, 1]
    assert result["bindings"][0] == {"text": source[1]["text"], "evidence": [1]}


def test_missing_subject_number_or_event_date_abstains():
    parts = ["What was Cedar's budget in 2021?", "What was Cedar's capacity in 2021?"]
    for budget in ["Maple's budget was 80 dollars in 2021.",
                   "Cedar's budget was approved in 2021.",
                   "A report in 2021 described Cedar's budget as 80 dollars.",
                   "Cedar's budget might be 80 dollars in 2021."]:
        config = deps(parts)
        if budget.startswith("A report"):
            config["event_years_fn"] = lambda c: {"2021"} if "capacity" in c else set()
        result = read_contrast("question", lines(budget, "Cedar's capacity was 40 seats in 2021."),
                               **config)
        assert result["answer"] is None


def test_agent_and_time_require_different_evidence():
    parts = ["Who opened Cedar?", "When did Cedar open?"]
    source = lines("Nora opened Cedar.", "Cedar opened on Monday.")
    result = read_contrast("question", source, **deps(parts))
    assert result["answer"] == "Nora opened Cedar.; Cedar opened on Monday."


def test_ambiguous_alternatives_abstain():
    parts = ["What was Cedar's budget?", "What was Cedar's capacity?"]
    source = lines("Cedar's budget was 80 dollars.", "Cedar's budget was 90 dollars.",
                   "Cedar's capacity was 40 seats.")
    assert read_contrast("question", source, **deps(parts))["answer"] is None


def test_single_uses_date_reader():
    part = "What was Cedar's budget?"
    source = lines("Cedar's budget was 80 dollars.")
    result = read_contrast(part, source, **deps([part]))
    assert result["answer"] == source[0]["text"]
    assert result["countTrace"]["count"] == 1
