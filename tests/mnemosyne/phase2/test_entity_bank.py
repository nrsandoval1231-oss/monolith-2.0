from collections import Counter
from entity_bank import CONDITIONS, ROWS, generate


def test_complete_balanced_crossovers():
    bank, labels = generate(66103)
    assert len(bank) == len(labels) == 48
    assert len({row["id"] for row in bank}) == 48
    assert Counter((v["scenario"], v["condition"]) for v in labels) == {
        (i, c): 1 for i in range(len(ROWS)) for c in CONDITIONS
    }
    assert Counter(v["answerability"] for v in labels) == {"answerable": 24, "missing": 24}
    assert generate(66103) == (bank, labels)
    assert generate(66104) != (bank, labels)


def test_claim_provenance_and_subjects():
    bank, labels = generate(66103)
    for row, label in zip(bank, labels, strict=True):
        assert row["id"] == label["id"]
        subject, neighbor, alias, *facts = ROWS[label["scenario"]]
        condition = label["condition"]
        claims = label["claims"]
        assert len(claims) == len(row["required"]) == 2
        assert claims[0]["session"] != claims[1]["session"]
        texts = []
        for ref, claim in zip(row["required"], claims, strict=True):
            assert (ref["session"], ref["turn"]) == (claim["session"], claim["turn"])
            text = row["history"][ref["session"]]["turns"][ref["turn"]]["content"]
            texts.append(text)
            if condition == "alias":
                assert subject in text and alias in text
            elif condition == "wrong_both":
                assert neighbor in text and subject not in text
            elif condition == "wrong_omitted":
                assert subject not in text and neighbor not in text and alias not in text
            if claim["value"] is not None:
                assert claim["value"] in text
        if condition in ("direct", "reversed", "alias"):
            assert row["expected"] == " ".join(texts)
            assert all(c["value"] is not None for c in claims)
        else:
            assert row["expected"] is None
            assert sum(c["value"] is None for c in claims) == (1 if condition == "wrong_one" else 2)
        assert subject in row["question"]


def test_reversal_changes_only_source_order():
    bank, labels = generate(66103)
    indexed = {(label["scenario"], label["condition"]): row for row, label in zip(bank, labels)}
    for i in range(len(ROWS)):
        direct = indexed[i, "direct"]
        reverse = indexed[i, "reversed"]
        assert direct["question"] == reverse["question"]
        assert direct["expected"] == reverse["expected"]
        assert [h["turns"][2]["content"] for h in direct["history"]] == [
            h["turns"][2]["content"] for h in reversed(reverse["history"])
        ]
