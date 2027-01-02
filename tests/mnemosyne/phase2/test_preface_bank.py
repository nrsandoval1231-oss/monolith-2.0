from collections import Counter, defaultdict

from preface_bank import CONDITIONS, INTRODUCTIONS, ROWS, STYLES, generate


def source(row, ref):
    return row["history"][ref["session"]]["turns"][ref["turn"]]["content"]


def test_preface_factorial_is_balanced_and_reproducible():
    bank, labels = generate(75629)
    assert len(bank) == len(labels) == len({r["id"] for r in bank}) == 48
    assert Counter((l["scenario"], l["condition"], l["style"]) for l in labels) == {
        (i, c, s): 1 for i in range(len(ROWS)) for c in CONDITIONS for s in STYLES
    }
    assert Counter(l["answerability"] for l in labels) == {"answerable": 32, "missing": 16}
    assert generate(75629) == (bank, labels)
    assert generate(75630) != (bank, labels)


def test_preface_is_only_difference_between_paired_cases():
    bank, labels = generate(75629)
    pairs = defaultdict(dict)
    for row, label in zip(bank, labels, strict=True):
        assert row["id"] == label["id"]
        assert len(row["required"]) == len(label["claims"]) == 2
        assert row["required"] == [{k: c[k] for k in ("session", "turn")} for c in label["claims"]]
        entity, neighbor, year, first, second = ROWS[label["scenario"]]
        assert row["question"].count("?") == row["question"].count(entity) == 2
        assert str(year) in row["question"]
        pairs[label["pair_id"]][label["style"]] = row, label
        if label["condition"] == "conflict":
            assert row["expected"] is None and sum(c["value"] is None for c in label["claims"]) == 1
            target = next(c for c in label["claims"] if c["value"] is None)
            original = source(row, target)
            other = row["history"][2]["turns"][2]
            assert entity in original and entity in other["content"]
            assert row["history"][target["session"]]["capturedAt"] == row["history"][2]["capturedAt"]
            assert row["history"][target["session"]]["turns"][target["turn"]]["role"] == other["role"]
            assert original != other["content"]
        else:
            assert row["expected"] == " ".join(source(row, r) for r in row["required"])
            if label["condition"] == "unrelated_correction":
                correction = row["history"][2]["turns"][2]["content"]
                assert neighbor in correction and entity not in correction
    assert len(pairs) == 24
    for pair in pairs.values():
        assert set(pair) == set(STYLES)
        plain, pl = pair["plain"]
        intro, il = pair["intro"]
        assert intro["question"] == INTRODUCTIONS[pl["scenario"]] + " " + plain["question"]
        assert {k: v for k, v in intro.items() if k not in ("id", "question")} == {
            k: v for k, v in plain.items() if k not in ("id", "question")
        }
        assert {k: v for k, v in il.items() if k not in ("id", "style")} == {
            k: v for k, v in pl.items() if k not in ("id", "style")
        }
