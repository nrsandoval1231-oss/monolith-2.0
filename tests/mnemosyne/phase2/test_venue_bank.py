from collections import Counter, defaultdict
from datetime import date, timedelta
import json
from pathlib import Path
import subprocess
import sys

from venue_bank import BASE, CONDITIONS, INTRODUCTIONS, ROWS, generate


def test_venue_balance_and_evidence():
    bank, labels = generate(80927)
    assert len(bank) == len(labels) == len({r["id"] for r in bank}) == 72
    assert Counter((l["scenario"], l["condition"], l["intro"]) for l in labels) == {
        (i, c, t): 1 for i in range(6) for c in CONDITIONS for t in (False, True)}
    assert Counter(l["answerability"] for l in labels) == {"answerable": 36, "missing": 36}
    assert generate(80927) == (bank, labels)
    assert generate(80928) != (bank, labels)
    for row, label in zip(bank, labels, strict=True):
        event, neighbor, first, person, day, verb, actor, recipient = ROWS[label["scenario"]]
        assert row["id"] == label["id"]
        assert row["question"].count("?") == row["question"].count(day) == 2
        assert recipient not in row["question"]
        assert row["question"].startswith(INTRODUCTIONS[label["scenario"]]) == label["intro"]
        assert row["required"] == [{k: c[k] for k in ("session", "turn")} for c in label["claims"]]
        assert label["fact_order"] == [0, 1] and len(row["required"]) == 2
        a, b = (row["history"][r["session"]]["turns"][r["turn"]]["content"] for r in row["required"])
        assert a == f"{person} {first} the {event} on {day}."
        affirmative = f"{actor} {verb} {recipient} at the {event} on {day}."
        negative = f"{actor} did not {BASE[verb]} {recipient}"
        condition = label["condition"]
        if condition in ("direct", "other_event", "other_day"):
            assert b.startswith(affirmative)
            assert row["expected"] == a + " " + b and label["claims"][1]["value"] == recipient
        else:
            assert row["expected"] is None and label["claims"][1]["value"] is None
        if condition == "other_event":
            assert f"{negative} at the {neighbor} on {day}." in b
        if condition == "other_day":
            other = (date.fromisoformat(day) + timedelta(days=1)).isoformat()
            assert f"{negative} at the {event} on {other}." in b
        if condition == "same_event":
            assert b == affirmative + f" A second account says {actor} did not {BASE[verb]} {recipient} at the {event} on {day}."
        if condition == "retracted":
            assert b.startswith(affirmative) and "That statement was retracted" in b
        if condition == "reversed":
            assert b == f"{recipient} {verb} {actor} at the {event} on {day}."


def test_intro_is_only_change():
    bank, labels = generate(80927)
    pairs = defaultdict(dict)
    for row, label in zip(bank, labels, strict=True):
        pairs[label["scenario"], label["condition"]][label["intro"]] = row, label
    for pair in pairs.values():
        plain, pl = pair[False]
        intro, il = pair[True]
        assert intro["question"] == INTRODUCTIONS[pl["scenario"]] + " " + plain["question"]
        assert {k: v for k, v in plain.items() if k not in ("id", "question")} == {
            k: v for k, v in intro.items() if k not in ("id", "question")}
        assert {k: v for k, v in pl.items() if k not in ("id", "intro")} == {
            k: v for k, v in il.items() if k not in ("id", "intro")}


def test_cli(tmp_path):
    script = Path(__file__).with_name("venue_bank.py")
    path = tmp_path / "labels.json"
    data = subprocess.check_output([sys.executable, str(script), "--seed", "80927", "--labels", str(path)])
    bank, labels = generate(80927)
    assert json.loads(data) == bank
    assert json.loads(path.read_text(encoding="utf-8")) == labels
