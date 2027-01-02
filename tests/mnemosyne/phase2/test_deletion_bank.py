from deletion_bank import generate
from reference_bank import ROWS, generate as reference_generate


def test_exact_deletions_preserve_everything_else():
    bank, labels = generate(74139)
    original, expected_labels = reference_generate(74139)
    assert labels == expected_labels and len(bank) == 48
    changed = 0
    for row, old, label in zip(bank, original, labels, strict=True):
        condition = label["condition"]
        if condition in ("wrong_conditional", "wrong_hedged", "wrong_denied", "reinstated"):
            ref = label["events"][1]
            turn = old["history"][ref["session"]]["turns"][ref["turn"]]
            before = turn["content"]
            name, alias = ROWS[label["scenario"]][:2]
            expected = before
            for a, b in ((name, alias), (alias, name)):
                expected = expected.replace(f" of the {a} project with the {b} project", "")
                expected = expected.replace(f" equating the {a} project with the {b} project", "")
            turn["content"] = expected
            changed += expected != before
        assert row == old
    assert 0 < changed < 32


def test_deletion_controls_are_reproducible():
    assert generate(74139) == generate(74139)
    assert generate(74139) != generate(74140)
