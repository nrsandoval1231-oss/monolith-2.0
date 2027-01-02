import focus_reader as focus


def test_clean_only_removes_transparent_wrappers():
    assert focus._clean("Could you tell me who actually opened the gate in 2021?") == (
        "who opened the gate in 2021?")
    for q in ("Who might have opened the gate?", "Who did not open the gate?",
              "Who opened the second gate after 2021?", "Who actually did not open it?"):
        out = focus._clean(q)
        for word in ("might", "not", "second", "after", "2021"):
            if word in q:
                assert word in out


def test_cleanup_and_guard_keep_original_citation():
    lines = [{"text": "Ada opened the gate in 2021."}]
    out = focus.read_focus("Please tell me who actually opened the gate in 2021?", lines)
    assert out["answer"] == lines[0]["text"]
    assert out["bindings"][0]["evidence"] == [0]
    assert out["tokens"] == 0


def test_wrong_date_and_speculation_are_not_actual_events():
    assert focus.read_focus("Who opened the gate in 2022?",
                            [{"text": "Ada opened the gate in 2021."}])["answer"] is None
    assert focus.read_focus("Who opened the gate?",
                            [{"text": "Ada might have opened the gate."}])["answer"] is None


def test_adjacent_withdrawal_vetoes_even_if_reader_selected(monkeypatch):
    lines = [{"text": "Ada opened the gate."}, {"text": "This claim was withdrawn."}]
    result = {"answer": lines[0]["text"], "evidence": [0], "tokens": 0,
              "bindings": [{"text": lines[0]["text"], "evidence": [0]}],
              "countTrace": {"count": 1, "tokens": 0, "invalid": False}}
    monkeypatch.setattr(focus, "read_measure", lambda q, s: result)
    assert focus.read_focus("Who opened the gate?", lines, check=False)["answer"]
    assert focus.read_focus("Who opened the gate?", lines)["answer"] is None


def test_quantity_check_requires_actor_value_and_scope():
    part = "How many gates did the survey record on 2021-05-12"
    assert focus._count_check(part, "The survey counted seven gates on 2021-05-12.")
    assert not focus._count_check(part, "The audit counted seven gates on 2021-05-12.")
    assert not focus._count_check(part, "The survey counted seven gates on 2022-05-12.")
    assert not focus._count_check(part, "The survey counted gates on 2021-05-12.")


def test_scheduling_is_a_completed_action():
    lines = [{"text": "Ada scheduled the opening."}, {"text": "This schedule may change."}]
    assert focus.read_focus("Who scheduled the opening?", lines)["answer"] == lines[0]["text"]
    assert focus.read_focus("Who opened the opening?", lines)["answer"] is None


def test_auxiliary_inversion_preserves_context():
    assert focus._clean("Where did the designer actually work in March?") == (
        "Where did the designer work in March?")
    assert focus._clean("What did Sam actually not sign?") == "What did Sam not sign?"
    for question in ('What did Alex say about "actually true"?', "If approved, what did Sam actually sign?"):
        assert focus._clean(question) == question
