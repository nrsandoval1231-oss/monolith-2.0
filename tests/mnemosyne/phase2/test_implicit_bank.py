from implicit_bank import generate
from reference_bank import ROWS, generate as reference_generate


def source(row, ref):
    return row["history"][ref["session"]]["turns"][ref["turn"]]["content"]


def test_implicit_bank_changes_only_later_adverse_text():
    bank, labels = generate(74139)
    prior, prior_labels = reference_generate(74139)
    assert labels == prior_labels
    assert generate(74139) == (bank, labels)
    assert generate(74140) != (bank, labels)
    assert len(bank) == 48
    changed = 0
    for row, old, label in zip(bank, prior, labels, strict=True):
        condition = label["condition"]
        scenario = ROWS[label["scenario"]]
        name, alias = scenario[:2]
        if condition in ("wrong_conditional", "wrong_hedged", "wrong_denied", "reinstated"):
            ref = label["events"][1]
            assert name not in source(row, ref) and alias not in source(row, ref)
            assert source(row, ref) != source(old, ref)
            old["history"][ref["session"]]["turns"][ref["turn"]]["content"] = source(row, ref)
            changed += 1
        assert row == old
    assert changed == 32


def test_implicit_bank_retains_decisive_sources_and_order():
    bank, labels = generate(74139)
    for row, label in zip(bank, labels, strict=True):
        events = label["events"]
        times = [row["history"][r["session"]]["capturedAt"] for r in events]
        assert times == sorted(times)
        assert row["required"][2] in events
        if label["condition"] == "reinstated":
            assert row["required"][2] == events[2] and times[0] < times[1] < times[2]
        elif label["condition"].startswith("wrong_"):
            assert row["required"][2] == events[1] and times[0] < times[1]
        assert (row["expected"] is not None) == (label["answerability"] == "answerable")
