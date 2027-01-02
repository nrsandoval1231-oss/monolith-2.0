from name_guard import _names, read_named


def lines(*texts):
    return [{"text": t, "date": "", "speaker": ""} for t in texts]


def test_names_are_question_only_and_possessives_normalized():
    assert _names("For Atlas's trial in 2020, give the leader and count.") == {"atlas"}
    assert _names("Compare North-Star with Cedar.") == {"north-star", "cedar"}


def test_rejects_unattested_trial():
    result = read_named("For the Atlas trial in 2020, give the leader and the count.",
                        lines("Neri was the leader of the Boreal trial in 2020.",
                              "The Boreal trial count was forty in 2020."))
    assert result["answer"] is None
    assert result["evidence"] == []
    assert result["tokens"] == 0


def test_keeps_attested_trial():
    result = read_named("For the Atlas trial in 2020, give the leader and the count.",
                        lines("Neri was the leader of the Atlas trial in 2020.",
                              "The Atlas trial count was forty in 2020."))
    assert result["answer"]
    assert result["evidence"] == [0, 1]


def test_no_name_is_conservative():
    assert read_named("What was the budget?", lines("The budget was 40."))["answer"] is None
