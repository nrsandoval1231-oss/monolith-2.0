from prefix_model import TRAIN, normalize


def test_training_schema_and_no_duplicate_rows():
    assert len(TRAIN) == len(set(TRAIN))
    assert {label for label, _ in TRAIN} == {0, 1}
    assert all(isinstance(text, str) and text.endswith(".") for _, text in TRAIN)


def test_composed_discourse_prefix():
    q = "Please answer in a concise paragraph. Who opened the gate?"
    assert normalize(q) == "Who opened the gate?"


def test_protects_scope_and_roles():
    body = " Who opened the gate?"
    for prefix in ("Please answer only for the northern office.",
                   "I have a question about the second review.",
                   "Please answer for Ada.",
                   "The owner did not approve the report.",
                   "Please answer after 2021.",
                   "Please answer if the reviewer agrees.",
                   "Use the latest figures.",
                   "Please list the exceptions."):
        assert normalize(prefix + body) == prefix + body


def test_preserves_other_requests_and_unrecognized_context():
    for q in ("Please explain the difference. Who opened the gate?",
              "Who opened the gate? When did it open?",
              "The gate is open. Who opened it?",
              "Please answer briefly. Who opened the gate? Why was it closed?"):
        assert normalize(q) == q or normalize(q) == (
            "Who opened the gate? Why was it closed?")


def test_classifier_only_mode_does_not_change_scope_in_safe_mode():
    q = "Please answer for the original owner. Who opened the gate?"
    assert normalize(q, safe=True) == q
