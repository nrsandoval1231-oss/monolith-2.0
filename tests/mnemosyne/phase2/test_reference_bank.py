from collections import Counter

from reference_bank import CONDITIONS, ROWS, generate


def source(row, ref):
    return row["history"][ref["session"]]["turns"][ref["turn"]]["content"]


def time(row, ref):
    return row["history"][ref["session"]]["capturedAt"]


def test_reference_bank_balanced_and_reproducible():
    bank, labels = generate(74139)
    assert len(bank) == len(labels) == len({r["id"] for r in bank}) == 48
    assert Counter((l["scenario"], l["condition"]) for l in labels) == {
        (i, c): 1 for i in range(len(ROWS)) for c in CONDITIONS
    }
    assert Counter(l["answerability"] for l in labels) == {"answerable": 24, "missing": 24}
    assert generate(74139) == (bank, labels)
    assert generate(74140) != (bank, labels)


def test_later_qualifiers_have_separate_dated_provenance():
    bank, labels = generate(74139)
    forms = {}
    scrambled = 0
    for row, label in zip(bank, labels, strict=True):
        name, alias, other, leader, unit, amount = ROWS[label["scenario"]]
        condition = label["condition"]
        refs, events, claims = row["required"], label["events"], label["claims"]
        assert row["id"] == label["id"] and name in row["question"]
        assert len(refs) == 3 and len(claims) == 2
        assert refs[:2] == [{k: c[k] for k in ("session", "turn")} for c in claims]
        assert refs[2] in events and len({(r["session"], r["turn"]) for r in refs}) == 3
        assert all(alias in source(row, r) for r in refs[:2])
        assert name in source(row, events[0]) and alias in source(row, events[0])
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
        if condition == "valid":
            assert len(events) == 1 and refs[2] == events[0]
        else:
            assert len(events) >= 2 and dates[0] < dates[1]
        if condition == "unrelated":
            assert refs[2] == events[0]
            assert other in source(row, events[1])
        elif condition == "reinstated":
            assert len(events) == 3 and dates[1] < dates[2] and refs[2] == events[2]
        elif condition.startswith("wrong_"):
            assert refs[2] == events[-1]
            forms.setdefault(condition, set()).add(source(row, events[-1]))
    assert all(len(v) == 8 for v in forms.values())
    assert set(forms) == {"wrong_conditional", "wrong_hedged", "wrong_denied"}
    assert 0 < scrambled < len(bank)
