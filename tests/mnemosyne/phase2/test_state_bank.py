from collections import Counter

from state_bank import CONDITIONS, ROWS, generate


def source(row, ref):
    return row["history"][ref["session"]]["turns"][ref["turn"]]["content"]


def timestamp(row, ref):
    return row["history"][ref["session"]]["capturedAt"]


def test_balanced_reproducible_state_histories():
    bank, labels = generate(71031)
    assert len(bank) == len(labels) == len({row["id"] for row in bank}) == 48
    assert Counter((label["scenario"], label["condition"]) for label in labels) == {
        (i, condition): 1 for i in range(len(ROWS)) for condition in CONDITIONS
    }
    assert Counter(label["answerability"] for label in labels) == {"answerable": 24, "missing": 24}
    assert generate(71031) == (bank, labels)
    assert generate(71032) != (bank, labels)


def test_state_events_and_citations():
    bank, labels = generate(71031)
    scrambled = 0
    for row, label in zip(bank, labels, strict=True):
        assert row["id"] == label["id"]
        name, alias, _, leader, _, amount = ROWS[label["scenario"]]
        condition = label["condition"]
        assert name in row["question"] and alias not in row["question"]
        claims, events = label["claims"], label["events"]
        assert len(claims) == 2 and len(row["required"]) == 3
        assert row["required"][:2] == [{k: c[k] for k in ("session", "turn")} for c in claims]
        assert all(alias in source(row, ref) for ref in row["required"][:2])
        times = [timestamp(row, ref) for ref in events]
        assert times == sorted(times)
        scrambled += [timestamp(row, {"session": i}) for i in range(len(row["history"]))] != sorted(
            timestamp(row, {"session": i}) for i in range(len(row["history"])))
        if condition in ("valid", "unrelated", "reinstated"):
            assert row["expected"] == " ".join(source(row, ref) for ref in row["required"][:2])
            assert [c["value"] for c in claims] == [leader, amount]
        else:
            assert row["expected"] is None and all(c["value"] is None for c in claims)
        decisive = source(row, row["required"][2])
        assert (name in decisive and alias in decisive)
        if condition == "reinstated":
            assert "Reinstatement:" in decisive and len(events) == 3
            assert "withdrawn" in source(row, events[1]) and times[1] < times[2]
        elif condition == "wrong_withdrawn":
            assert "withdrawn" in decisive and times[0] < times[1]
        elif condition in ("wrong_denied", "wrong_ambiguous"):
            assert "not known" in decisive and times[0] < times[1]
            if condition == "wrong_ambiguous":
                assert len(events) == 3 and times[1] == times[2]
                assert "also known" in source(row, events[2])
        elif condition == "unrelated":
            assert "Correction:" in source(row, events[1]) and name not in source(row, events[1])
    # Some even scenarios also place a late correction before earlier facts.
    assert scrambled == 44
