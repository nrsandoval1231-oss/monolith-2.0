from collections import Counter
from classes_bank import CONDITIONS, ROWS, generate


def test_balanced_reproducible_classes():
    bank, labels = generate(68491)
    assert len(bank) == len(labels) == len({r["id"] for r in bank}) == 48
    assert Counter((l["scenario"], l["condition"]) for l in labels) == {
        (i, c): 1 for i in range(len(ROWS)) for c in CONDITIONS
    }
    assert Counter(l["answerability"] for l in labels) == {"answerable": 24, "missing": 24}
    assert generate(68491) == (bank, labels)
    assert generate(68492) != (bank, labels)


def test_class_identity_bridge_provenance():
    bank, labels = generate(68491)
    for row, label in zip(bank, labels, strict=True):
        assert row["id"] == label["id"]
        name, alias, other, kind, leader, unit, amount = ROWS[label["scenario"]]
        condition = label["condition"]
        assert name in row["question"] and kind in row["question"]
        assert len(row["history"]) == 3 and len(label["claims"]) == 2
        texts = []
        for ref, claim in zip(row["required"][:2], label["claims"], strict=True):
            assert ref == {k: claim[k] for k in ("session", "turn")}
            text = row["history"][ref["session"]]["turns"][ref["turn"]]["content"]
            texts.append(text)
            assert (name if condition == "direct" else alias) in text
            if claim["value"] is not None:
                assert claim["value"] in text
        if condition in ("forward", "inverse"):
            assert len(row["required"]) == 3
            ref = row["required"][2]
            assert ref["session"] == (0 if condition == "forward" else 2)
            bridge = row["history"][ref["session"]]["turns"][ref["turn"]]["content"]
            assert name in bridge and alias in bridge
        else:
            assert len(row["required"]) == 2
        if condition in ("direct", "forward", "inverse"):
            assert row["expected"] == " ".join(texts)
            assert [c["value"] for c in label["claims"]] == [leader, amount]
        else:
            assert row["expected"] is None
            assert all(c["value"] is None for c in label["claims"])
