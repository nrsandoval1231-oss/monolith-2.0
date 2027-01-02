from collections import Counter
from bridge_bank import CONDITIONS, ROWS, generate


def test_balanced_reproducible_crossovers():
    bank, labels = generate(67113)
    assert len(bank) == len(labels) == len({r["id"] for r in bank}) == 48
    assert Counter((l["scenario"], l["condition"]) for l in labels) == {
        (i, c): 1 for i in range(len(ROWS)) for c in CONDITIONS
    }
    assert Counter(l["answerability"] for l in labels) == {"answerable": 24, "missing": 24}
    assert generate(67113) == (bank, labels)
    assert generate(67114) != (bank, labels)


def test_bridge_provenance_and_unlicensed_controls():
    bank, labels = generate(67113)
    for row, label in zip(bank, labels, strict=True):
        assert row["id"] == label["id"]
        name, alias, other, leader, unit, amount = ROWS[label["scenario"]]
        condition = label["condition"]
        assert name in row["question"]
        assert len(row["history"]) == 3
        claims = label["claims"]
        assert len(claims) == 2
        texts = []
        for ref, claim in zip(row["required"][:2], claims, strict=True):
            assert ref == {k: claim[k] for k in ("session", "turn")}
            text = row["history"][ref["session"]]["turns"][ref["turn"]]["content"]
            texts.append(text)
            assert (name if condition == "direct" else alias) in text
            if claim["value"] is not None:
                assert claim["value"] in text
        if condition in ("forward", "inverse"):
            assert len(row["required"]) == 3
            ref = row["required"][2]
            bridge = row["history"][ref["session"]]["turns"][ref["turn"]]["content"]
            assert name in bridge and alias in bridge and "also known as" in bridge
            assert ref["session"] not in {c["session"] for c in claims}
        else:
            assert len(row["required"]) == 2
        if condition in ("direct", "forward", "inverse"):
            assert row["expected"] == " ".join(texts)
            assert [c["value"] for c in claims] == [leader, amount]
        else:
            assert row["expected"] is None
            assert all(c["value"] is None for c in claims)
            bridge = row["history"][0]["turns"][2]["content"]
            if condition == "wrong_denied":
                assert "not known as" in bridge
            elif condition == "wrong_other":
                assert other in bridge and alias not in bridge
            else:
                assert name not in bridge and alias not in bridge
