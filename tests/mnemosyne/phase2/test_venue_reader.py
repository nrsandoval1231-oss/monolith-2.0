from venue_reader import read_venue


def test_unrelated_named_actor_denial_does_not_block():
    lines = [{"text": "Ada opened the gate in 2021."},
             {"text": "Birch did not open the gate in 2021."}]
    out = read_venue("What did Ada open in 2021?", lines)
    assert out["answer"] == lines[0]["text"]
    assert out["evidence"] == [0]
    assert out["bindings"][0]["evidence"] == [0]
    assert out["countTrace"]["count"] == 1


def test_relevant_denial_and_unknown_actor_are_preserved():
    lines = [{"text": "Ada opened the gate in 2021."},
             {"text": "Ada did not open the gate in 2021."}]
    assert read_venue("What did Ada open in 2021?", lines)["answer"] is None
    lines[1] = {"text": "Birch did not open the gate in 2021."}
    assert read_venue("Who opened the gate in 2021?", lines)["answer"] is None


def test_explicit_different_date_can_be_scoped():
    lines = [{"text": "Ada opened the gate in 2021."},
             {"text": "Ada did not open the gate in 2020."}]
    assert read_venue("Who opened the gate in 2021?", lines)["evidence"] == [0]
    assert read_venue("Who opened the gate?", lines)["answer"] is None


def test_withdrawal_and_ambiguous_anaphora_remain_visible():
    lines = [{"text": "Ada opened the gate."},
             {"text": "Birch did not open the gate."},
             {"text": "This claim was withdrawn."}]
    assert read_venue("When did Ada open the gate?", lines)["answer"] is None
    lines = [{"text": "Ada opened the gate."}, {"text": "This claim was withdrawn."}]
    assert read_venue("Who opened the gate?", lines)["answer"] is None


def test_conditional_and_role_reversal_cannot_supply_answer():
    lines = [{"text": "If Ada opened the gate, Birch left."}]
    assert read_venue("Who opened the gate?", lines)["answer"] is None
    lines = [{"text": "Ada hired Birch."}, {"text": "Birch did not hire Ada."}]
    assert read_venue("Who did Birch hire?", lines)["answer"] is None


def test_sanitized_negation_never_becomes_answer():
    lines = [{"text": "Birch did not open the gate."}]
    assert read_venue("When did Ada open the gate?", lines)["answer"] is None
    assert lines[0]["text"] == "Birch did not open the gate."


def test_named_event_scope_and_requested_day_are_independent():
    from venue_reader import _unrelated, _variants
    q = "Who did Ada brief at the Cedar forum on 2021-05-12"
    variants = [_variants(q)]
    assert _unrelated("Ada did not brief Birch at the Harbor forum on 2021-05-12.", q, variants)
    assert _unrelated("Ada did not brief Birch at the Cedar forum on 2021-05-13.", q, variants)
    assert not _unrelated("Ada did not brief Birch at the Cedar forum on 2021-05-12.", q, variants)


def test_same_recipient_and_named_event_different_day():
    from venue_reader import _unrelated, _variants
    q = "Who did Ada brief at the Cedar forum on 2021-05-12"
    assert _unrelated("Ada did not brief Birch at the Cedar forum on 2021-05-13.",
                      q, [_variants(q)])
    assert not _unrelated("Ada did not brief Birch at the Cedar forum.",
                          q, [_variants(q)])
