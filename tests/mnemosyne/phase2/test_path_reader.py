from path_reader import read_path


def lines(*texts):
    return [{"text": text, "date": "", "speaker": ""} for text in texts]


def test_multi_hop_proof_is_attached_to_each_answer():
    result = read_path("For Atlas in 2020, give the leader and the count.",
                       lines("Atlas is also known as Boreal.", "Boreal is also known as Cedar.",
                             "Neri was the leader of Cedar in 2020.",
                             "The Cedar count was forty in 2020."))
    assert result["answer"] is not None
    assert [b["evidence"] for b in result["bindings"]] == [[0, 1, 2], [0, 1, 3]]


def test_negated_bridge_cannot_prove_identity():
    result = read_path("For Atlas in 2020, give the count.",
                       lines("Atlas is also known as Boreal.", "Boreal is not Cedar.",
                             "Boreal is also known as Cedar.", "The Cedar count was forty in 2020."))
    assert result["answer"] is None


def test_uncertain_bridge_cannot_prove_identity():
    result = read_path("For Atlas in 2020, give the count.",
                       lines("Atlas might be Boreal.", "The Boreal count was forty in 2020."))
    assert result["answer"] is None


def test_ambiguous_bridge_is_rejected():
    result = read_path("For Atlas in 2020, give the count.",
                       lines("Atlas is also known as Boreal.", "Atlas is also known as Cedar.",
                             "The Boreal count was forty in 2020."))
    assert result["answer"] is None


def test_wrong_subject_and_wrong_year_are_rejected():
    assert read_path("For Atlas in 2020, give the count.",
                     lines("The Boreal count was forty in 2020."))["answer"] is None
    assert read_path("For Atlas in 2020, give the count.",
                     lines("The Atlas count was forty in 2021."))["answer"] is None


def test_shared_scope_is_preserved_in_role_order():
    result = read_path("For Atlas in 2020, give the leader and the count.",
                       lines("The Atlas count was forty in 2020.",
                             "Neri was the leader of Atlas in 2020."))
    assert [b["evidence"] for b in result["bindings"]] == [[1], [0]]


def test_conflicting_identity_declarations_are_rejected():
    result = read_path("For Atlas in 2020, give the count.",
                       lines("Atlas is also known as Boreal.", "Atlas is not known as Boreal.",
                             "The Boreal count was forty in 2020."))
    assert result["answer"] is None


def test_shared_alias_does_not_merge_separate_names():
    result = read_path("For Atlas in 2020, give the count.",
                       lines("Atlas is also known as Cedar.", "Boreal is also known as Cedar.",
                             "The Cedar count was forty in 2020."))
    assert result["answer"] is None
