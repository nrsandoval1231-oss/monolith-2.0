from measure_reader import read_measure


def test_narrow_count_observation_returns_original_source():
    lines = [{"text": "On May 12, 2021, the survey counted seven gates."}]
    q = "How many gates did the survey record on 2021-05-12?"
    result = read_measure(q, lines)
    assert result["evidence"] == [0]
    assert result["bindings"][0]["text"] == lines[0]["text"]
    assert result["answer"] == lines[0]["text"]


def test_narrow_rejects_other_predicates_broad_is_unsafe_comparison():
    lines = [{"text": "The survey photographed seven gates on 2021-05-12."}]
    q = "How many gates did the survey record on 2021-05-12?"
    assert read_measure(q, lines)["answer"] is None
    assert read_measure(q, lines, broad=True)["evidence"] == [0]


def test_rejects_estimates_negation_and_hypotheticals():
    q = "How many gates did the survey record on 2021-05-12?"
    for sentence in ("The survey estimated seven gates on 2021-05-12.",
                     "The survey did not count seven gates on 2021-05-12.",
                     "The survey might have counted seven gates on 2021-05-12."):
        assert read_measure(q, [{"text": sentence}])["answer"] is None
        assert read_measure(q, [{"text": sentence}], broad=True)["answer"] is None


def test_conflicts_and_wrong_actor_or_date():
    q = "How many gates did the survey record on 2021-05-12?"
    assert read_measure(q, [{"text": "The survey counted seven gates on 2021-05-12."},
                            {"text": "The survey counted eight gates on 2021-05-12."}])["answer"] is None
    assert read_measure(q, [{"text": "The audit counted seven gates on 2021-05-12."}])["answer"] is None
    assert read_measure(q, [{"text": "The survey counted seven gates on 2020-05-12."}])["answer"] is None


def test_independent_other_question_and_indices():
    lines = [{"text": "Ada opened the gate on 2021-05-12."},
             {"text": "The survey logged seven gates on 2021-05-12."}]
    result = read_measure("Who opened the gate on 2021-05-12? "
                          "How many gates did the survey record on 2021-05-12?", lines)
    assert result["evidence"] == [0, 1]
    assert [b["evidence"] for b in result["bindings"]] == [[0], [1]]
    assert result["tokens"] == 0

def test_denied_count_vetoes_an_affirmative():
    q = "How many gates did the survey record on 2021-05-12?"
    lines = [{"text": "The survey counted seven gates on 2021-05-12."},
             {"text": "The survey did not count seven gates on 2021-05-12."}]
    assert read_measure(q, lines)["answer"] is None


def test_measure_dispatch(monkeypatch):
    import measure_reader
    import measure_guard
    import reader

    monkeypatch.setattr(measure_reader, "read_measure", lambda q, lines, broad: {"answer": str(broad)})
    monkeypatch.setattr(measure_guard, "read_guard", lambda q, lines: {"answer": "guard"})
    for mode, expected in [("measnarrow", "False"), ("measbroad", "True"), ("measguard", "guard")]:
        assert reader.run(mode, "?", [])["answer"] == expected
