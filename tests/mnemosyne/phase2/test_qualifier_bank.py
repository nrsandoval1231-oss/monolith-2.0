from collections import Counter

from qualifier_bank import CONDITIONS, ROWS, generate


def source(row, ref):
    return row["history"][ref["session"]]["turns"][ref["turn"]]["content"]


def time(row, ref):
    return row["history"][ref["session"]]["capturedAt"]


def test_balanced_and_reproducible():
    bank, labels = generate(74023)
    assert len(bank) == len(labels) == len({r["id"] for r in bank}) == 48
    assert Counter((l["scenario"], l["condition"]) for l in labels) == {
        (i, c): 1 for i in range(len(ROWS)) for c in CONDITIONS
    }
    assert Counter(l["answerability"] for l in labels) == {"answerable": 24, "missing": 24}
    assert generate(74023) == (bank, labels)
    assert generate(74024) != (bank, labels)


def test_provenance_and_qualification():
    bank, labels = generate(74023)
    positions, forms = set(), set()
    scrambled = 0
    for row, label in zip(bank, labels, strict=True):
        name, alias, other, leader, unit, amount = ROWS[label["scenario"]]
        condition = label["condition"]
        assert row["id"] == label["id"] and name in row["question"]
        refs, events, claims = row["required"], label["events"], label["claims"]
        assert len(refs) == 3 and len(claims) == 2
        assert refs[:2] == [{k: c[k] for k in ("session", "turn")} for c in claims]
        assert len({(r["session"], r["turn"]) for r in refs}) == 3
        assert refs[2] in events
        assert all(alias in source(row, r) for r in refs[:2])
        assert all(name in source(row, e) and alias in source(row, e) for e in events)
        dates = [time(row, e) for e in events]
        assert dates == sorted(dates)
        scrambled += [s["capturedAt"] for s in row["history"]] != sorted(
            s["capturedAt"] for s in row["history"]
        )
        if condition in ("valid", "unrelated", "reinstated"):
            assert row["expected"] == " ".join(source(row, r) for r in refs[:2])
            assert [c["value"] for c in claims] == [leader, amount]
        else:
            assert row["expected"] is None and all(c["value"] is None for c in claims)
        if condition == "unrelated":
            sentences = source(row, events[0]).split(". ")
            assert len(sentences) == 2
            unrelated = next(s for s in sentences if other in s)
            assert name not in unrelated and alias not in unrelated
            positions.add(sentences.index(unrelated))
        elif condition == "reinstated":
            assert len(events) == 3 and dates[0] < dates[1] < dates[2]
            assert refs[2] == events[2]
        elif condition == "wrong_conditional":
            forms.add(source(row, events[0]))
            assert len(events) == 1
        elif condition == "wrong_denied":
            assert len(events) == 2 and dates[0] < dates[1] and refs[2] == events[1]
    assert positions == {0, 1} and len(forms) == 8
    assert 0 < scrambled < len(bank)
