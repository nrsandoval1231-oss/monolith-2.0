from collections import Counter, defaultdict

from interrogative_bank import CONDITIONS, INTRODUCTIONS, ROWS, STYLES, generate


def source(row, ref):
    return row["history"][ref["session"]]["turns"][ref["turn"]]["content"]


def test_interrogative_balance():
    bank, labels = generate(76217)
    assert len(bank) == len(labels) == len({r["id"] for r in bank}) == 48
    assert Counter((l["scenario"], l["condition"], l["style"]) for l in labels) == {
        (i, c, s): 1 for i in range(len(ROWS)) for c in CONDITIONS for s in STYLES
    }
    assert Counter(l["answerability"] for l in labels) == {"answerable": 32, "missing": 16}
    assert generate(76217) == (bank, labels)
    assert generate(76218) != (bank, labels)


def test_interrogative_pairs_and_evidence():
    bank, labels = generate(76217)
    pairs = defaultdict(dict)
    for row, label in zip(bank, labels, strict=True):
        assert row["id"] == label["id"]
        event, neighbor, chair, d1, d2, _, _, value, _ = ROWS[label["scenario"]]
        assert d1 != d2
        assert row["question"].count("?") == row["question"].count(event) == 2
        assert d1 in row["question"] and d2 in row["question"]
        assert len(row["required"]) == len(label["claims"]) == 2
        assert row["required"] == [{k: c[k] for k in ("session", "turn")} for c in label["claims"]]
        values = [c["value"] for c in label["claims"]]
        assert label["fact_order"] == [0, 1]
        assert values[0] == chair
        assert source(row, row["required"][0]) == f"{chair} chaired the {event} on {d1}."
        if label["condition"] == "missing_or_reversed":
            assert sum(v is None for v in values) == 1
            assert row["expected"] is None
        else:
            assert set(values) == {chair, value}
            assert row["expected"] == " ".join(source(row, r) for r in row["required"])
        if label["condition"] == "named_date_distraction":
            assert len(row["history"]) == 4
            assert neighbor in row["history"][2]["turns"][2]["content"]
            assert event in row["history"][3]["turns"][2]["content"]
            assert "January 2, 2016" in row["history"][3]["turns"][2]["content"]
        pairs[label["pair_id"]][label["style"]] = row, label
    assert len(pairs) == 24
    for pair in pairs.values():
        plain, pl = pair["plain"]
        intro, il = pair["intro"]
        assert intro["question"] == INTRODUCTIONS[pl["scenario"]] + " " + plain["question"]
        assert {k: v for k, v in intro.items() if k not in ("id", "question")} == {
            k: v for k, v in plain.items() if k not in ("id", "question")
        }
        assert {k: v for k, v in il.items() if k not in ("id", "style")} == {
            k: v for k, v in pl.items() if k not in ("id", "style")
        }
