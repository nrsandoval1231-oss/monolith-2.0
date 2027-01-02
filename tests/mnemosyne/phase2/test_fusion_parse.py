import fusion_parse as fusion


def lines(*texts):
    return [{"text": t, "speaker": "Recorder", "date": "2025-01-15"} for t in texts]


def single(text, index):
    return {"answer": text, "evidence": [index], "tokens": 0,
            "countTrace": {"count": 1, "tokens": 0, "invalid": False}}


def test_intro_and_explicit_questions_compose_in_request_order():
    source = lines("Birch capacity was 80.", "Cedar budget was 42.")
    result = fusion.read_parse("Could you tell me what was Cedar's budget? What was Birch's capacity?", source)
    assert result["answer"] == "Cedar budget was 42.; Birch capacity was 80."
    assert [b["evidence"] for b in result["bindings"]] == [[1], [0]]
    assert result["countTrace"] == {"count": 2, "tokens": 0, "invalid": False}


def test_missing_second_answer_is_not_partial():
    result = fusion.read_parse("What was Cedar's budget? What was Birch's capacity?",
                               lines("Cedar budget was 42."))
    assert result["answer"] is None and result["evidence"] == [] and "bindings" not in result


def test_disagreeing_readers_and_fabricated_claims_are_vetoed(monkeypatch):
    source = lines("Cedar budget was 42.", "Cedar budget was 43.")
    monkeypatch.setattr(fusion, "read_measure", lambda q, ls: single(ls[0]["text"], 0))
    monkeypatch.setattr(fusion, "read_control", lambda q, ls: single(ls[1]["text"], 1))
    assert fusion.read_parse("What was Cedar's budget?", source)["answer"] is None
    monkeypatch.setattr(fusion, "read_control", lambda q, ls: single("Cedar budget was 99.", 0))
    assert fusion.read_parse("What was Cedar's budget?", source)["answer"] is None


def test_abstaining_reader_cannot_hide_contrary_source(monkeypatch):
    source = lines("Cedar budget was 42.", "Cedar budget was 43.")
    monkeypatch.setattr(fusion, "read_measure", lambda q, ls: single(ls[0]["text"], 0))
    monkeypatch.setattr(fusion, "read_control", lambda q, ls: {"answer": None})
    assert fusion.read_parse("What was Cedar's budget?", source)["answer"] is None
    source = lines("Cedar budget was 42. This figure was withdrawn.")
    assert fusion.read_parse("What was Cedar's budget?", source)["answer"] is None


def test_temporal_qualifier_survives_routing(monkeypatch):
    seen = []

    def reader(q, ls):
        seen.append(q)
        return {"answer": None, "evidence": [], "tokens": 0,
                "countTrace": {"count": 1, "tokens": 0, "invalid": False}}

    monkeypatch.setattr(fusion, "read_measure", reader)
    monkeypatch.setattr(fusion, "read_control", reader)
    fusion.read_parse("Please tell me what was Cedar's budget before June 2024?", [])
    assert seen == ["what was Cedar's budget before June 2024?"] * 2


def test_count_projection_and_oversplit():
    source = lines("Cedar recorded 42 incidents.")
    r = fusion.read_parse("How many incidents did Cedar record?", source)
    assert r["answer"] == source[0]["text"]
    r = fusion.read_parse("Who leads Cedar? Who leads Birch? Who leads Maple?", [])
    assert r["answer"] is None and r["countTrace"]["count"] == 3
