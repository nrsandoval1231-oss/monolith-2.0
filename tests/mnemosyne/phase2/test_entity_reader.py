from entity_reader import read_entity


def lines(*texts):
    return [{"text": text, "date": "", "speaker": ""} for text in texts]


def test_missing_named_subject_is_rejected():
    result = read_entity("For the Atlas trial in 2020, give the leader and the count.",
                         lines("Neri was the leader of the Boreal trial in 2020.",
                               "The Boreal trial count was forty in 2020."))
    assert result["answer"] is None
    assert result["evidence"] == []


def test_explicit_alias_requires_provenance():
    result = read_entity("For the Atlas trial in 2020, give the leader and the count.",
                         lines("Atlas is also known as Boreal.",
                               "Neri was the leader of the Boreal trial in 2020.",
                               "The Boreal trial count was forty in 2020."))
    assert result["answer"] is not None
    assert result["evidence"] == [0, 1, 2]
    assert all(0 in binding["evidence"] for binding in result["bindings"])


def test_no_implicit_alias_from_shared_generic_noun():
    result = read_entity("For the Atlas trial in 2020, give the count.",
                         lines("The Boreal trial count was forty in 2020."))
    assert result["answer"] is None


def test_wrong_year_is_rejected():
    result = read_entity("For the Atlas trial in 2020, give the count.",
                         lines("The Atlas trial count was forty in 2021."))
    assert result["answer"] is None


def test_assigns_roles_in_request_order():
    result = read_entity("For the Atlas trial in 2020, give the leader and the count.",
                         lines("The Atlas trial count was forty in 2020.",
                               "Neri was the leader of the Atlas trial in 2020."))
    assert result["answer"] is not None
    assert [b["evidence"] for b in result["bindings"]] == [[1], [0]]
