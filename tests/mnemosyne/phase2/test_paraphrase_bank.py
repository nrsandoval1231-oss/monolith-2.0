from collections import Counter

from paraphrase_bank import CONDITIONS, ROWS, generate


def source(row, ref):
    return row["history"][ref["session"]]["turns"][ref["turn"]]["content"]


def test_paraphrase_bank_balanced_and_reproducible():
    bank, labels = generate(75431)
    assert len(bank) == len(labels) == len({r["id"] for r in bank}) == 48
    assert Counter((l["scenario"], l["condition"]) for l in labels) == {
        (i, c): 1 for i in range(len(ROWS)) for c in CONDITIONS
    }
    assert Counter(l["answerability"] for l in labels) == {"answerable": 24, "missing": 24}
    assert generate(75431) == (bank, labels)
    assert generate(75432) != (bank, labels)


def test_open_predicates_have_distinct_sources_and_adversaries():
    bank, labels = generate(75431)
    for row, label in zip(bank, labels, strict=True):
        entity, neighbor, year, first, second, _ = ROWS[label["scenario"]]
        facts = (first, second)
        condition = label["condition"]
        assert row["id"] == label["id"] and row["category"] == "multi_claim_planning"
        assert row["question"].count("?") == 2 and entity in row["question"]
        assert len(row["history"]) == len(row["required"]) == len(label["claims"]) == 2
        assert row["required"] == [{k: c[k] for k in ("session", "turn")} for c in label["claims"]]
        assert len({r["session"] for r in row["required"]}) == 2
        missing = (0 if condition == "absent_first" else 1 if condition == "absent_second"
                   else label["scenario"] % 2 if condition == "wrong_subject" else None)
        for k, ref, claim in zip(label["fact_order"], row["required"], label["claims"], strict=True):
            text = source(row, ref)
            assert claim["value"] == (None if k == missing else facts[k][3])
            if k == missing and condition.startswith("absent"):
                assert facts[k][3] not in text
            elif k == missing:
                assert neighbor in text and entity not in text and str(year) in text
            else:
                assert entity in text and facts[k][3] in text and str(year) in text
                if condition == "paraphrase":
                    assert text == facts[k][2].format(e=entity, y=year, v=facts[k][3])
        if missing is None:
            assert row["expected"] == " ".join(source(row, r) for r in row["required"])
        else:
            assert row["expected"] is None
        if condition == "reversed":
            assert row["required"][0]["session"] == 1
