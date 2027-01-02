from collections import Counter

from notice_bank import CONDITIONS, ROWS, generate


def source(row, ref):
    return row["history"][ref["session"]]["turns"][ref["turn"]]["content"]


def time(row, ref):
    return row["history"][ref["session"]]["capturedAt"]


def test_notice_bank_balanced_and_reproducible():
    bank, labels = generate(72901)
    assert len(bank) == len(labels) == len({r["id"] for r in bank}) == 48
    assert Counter((l["scenario"], l["condition"]) for l in labels) == {
        (i, condition): 1 for i in range(len(ROWS)) for condition in CONDITIONS
    }
    assert Counter(l["answerability"] for l in labels) == {"answerable": 24, "missing": 24}
    assert generate(72901) == (bank, labels)
    assert generate(72902) != (bank, labels)


def test_notice_bank_evidence_and_order():
    bank, labels = generate(72901)
    withdrawal_forms, restoration_forms = set(), set()
    scrambled = 0
    for row, label in zip(bank, labels, strict=True):
        assert row["id"] == label["id"]
        name, alias, other, leader, unit, amount = ROWS[label["scenario"]]
        condition = label["condition"]
        claims, events = label["claims"], label["events"]
        assert len(claims) == 2 and len(row["required"]) == 3
        assert row["required"][:2] == [{k: c[k] for k in ("session", "turn")} for c in claims]
        assert all(alias in source(row, ref) for ref in row["required"][:2])
        assert name in row["question"] and alias not in row["question"]
        assert all(name in source(row, event) and alias in source(row, event)
                   for event in events if other not in source(row, event))
        times = [time(row, event) for event in events]
        assert times == sorted(times)
        scrambled += [time(row, {"session": i}) for i in range(len(row["history"]))] != sorted(
            time(row, {"session": i}) for i in range(len(row["history"])))
        if condition in ("valid", "unrelated", "reinstated"):
            assert row["expected"] == " ".join(source(row, ref) for ref in row["required"][:2])
            assert [c["value"] for c in claims] == [leader, amount]
        else:
            assert row["expected"] is None and all(c["value"] is None for c in claims)
        if condition in ("reinstated", "wrong_withdrawn"):
            withdrawal_forms.add(source(row, events[1]))
            assert times[0] < times[1]
        if condition == "reinstated":
            assert len(events) == 3 and times[1] < times[2]
            assert row["required"][2] == events[2]
            restoration_forms.add(source(row, events[2]))
        elif condition == "wrong_ambiguous":
            assert len(events) == 3 and times[1] == times[2]
        elif condition == "wrong_withdrawn":
            assert row["required"][2] == events[1]
        if condition == "unrelated":
            assert other in source(row, events[1]) and name not in source(row, events[1])
        if label["scenario"] % 2 == 0:
            distractors = [s for s in row["history"] if "opened its exhibition" in s["turns"][2]["content"]]
            assert len(distractors) == 1 and other in distractors[0]["turns"][2]["content"]
    assert len(withdrawal_forms) == len(restoration_forms) == 8
    assert 0 < scrambled < len(bank)


def test_state_notices_are_single_sentences():
    bank, labels = generate(72901)
    for row, label in zip(bank, labels, strict=True):
        for ref in label["events"]:
            text = source(row, ref)
            assert text.endswith(".") and text.count(".") == 1
        assert len(label["events"]) >= 1
