from collections import Counter

from clause_bank import CONDITIONS, ROWS, generate


def source(row, ref):
    return row["history"][ref["session"]]["turns"][ref["turn"]]["content"]


def time(row, ref):
    return row["history"][ref["session"]]["capturedAt"]


def test_clause_bank_is_balanced_and_reproducible():
    bank, labels = generate(73517)
    assert len(bank) == len(labels) == len({r["id"] for r in bank}) == 48
    assert Counter((l["scenario"], l["condition"]) for l in labels) == {
        (i, condition): 1 for i in range(len(ROWS)) for condition in CONDITIONS
    }
    assert Counter(l["answerability"] for l in labels) == {"answerable": 24, "missing": 24}
    assert generate(73517) == (bank, labels)
    assert generate(73518) != (bank, labels)


def test_clause_bank_identity_and_provenance():
    bank, labels = generate(73517)
    conditions_seen = set()
    scrambled = 0
    for row, label in zip(bank, labels, strict=True):
        assert row["id"] == label["id"]
        name, alias, other, leader, unit, amount = ROWS[label["scenario"]]
        condition = label["condition"]
        conditions_seen.add(condition)
        claims, events = label["claims"], label["events"]
        required = row["required"]
        assert len(claims) == 2 and len(required) == 3
        assert required[:2] == [{k: c[k] for k in ("session", "turn")} for c in claims]
        assert required[2] in events and len({(r["session"], r["turn"]) for r in required}) == 3
        assert all(alias in source(row, ref) for ref in required[:2])
        assert name in row["question"] and alias not in row["question"]
        assert all(name in source(row, event) and alias in source(row, event) for event in events)
        dates = [time(row, event) for event in events]
        assert dates == sorted(dates)
        scrambled += [s["capturedAt"] for s in row["history"]] != sorted(
            s["capturedAt"] for s in row["history"]
        )
        if condition in ("valid", "unrelated", "reinstated"):
            assert row["expected"] == " ".join(source(row, ref) for ref in required[:2])
            assert [c["value"] for c in claims] == [leader, amount]
        else:
            assert row["expected"] is None and all(c["value"] is None for c in claims)
        if condition == "unrelated":
            first, second = source(row, events[0]).split(". ", 1)
            assert name in first and alias in first and "if" not in first
            assert other in second and "if" in second
        elif condition == "reinstated":
            assert len(events) == 3 and dates[0] < dates[1] < dates[2]
            assert required[2] == events[2]
        elif condition == "wrong_conditional":
            assert len(events) == 1 and any(word in source(row, events[0]).lower() for word in ("if", "provided"))
        elif condition == "wrong_denied":
            assert len(events) == 2 and required[2] == events[1]
            assert dates[0] < dates[1]
    assert conditions_seen == set(CONDITIONS)
    assert 0 < scrambled < len(bank)
