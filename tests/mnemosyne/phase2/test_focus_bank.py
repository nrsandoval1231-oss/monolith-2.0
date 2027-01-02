from collections import Counter, defaultdict
import json
from pathlib import Path
import subprocess
import sys

from focus_bank import BASE, CONDITIONS, INTRODUCTIONS, ROWS, generate


def test_focus_balance_and_evidence():
    bank, labels = generate(80519)
    assert len(bank) == len(labels) == len({r["id"] for r in bank}) == 96
    assert Counter((l["scenario"], l["condition"], l["emphasis"], l["intro"]) for l in labels) == {
        (i, c, e, t): 1 for i in range(6) for c in CONDITIONS for e in (False, True) for t in (False, True)}
    assert Counter(l["answerability"] for l in labels) == {"answerable": 48, "missing": 48}
    assert generate(80519) == (bank, labels)
    assert generate(80520) != (bank, labels)
    for row, label in zip(bank, labels, strict=True):
        event, neighbor, first, person, day, verb, actor, recipient = ROWS[label["scenario"]]
        assert row["id"] == label["id"]
        assert row["question"].count("?") == row["question"].count(day) == 2
        assert f"Whom did {actor} " in row["question"]
        assert recipient not in row["question"]
        assert ("actually " in row["question"]) == label["emphasis"]
        assert row["question"].startswith(INTRODUCTIONS[label["scenario"]]) == label["intro"]
        assert row["required"] == [{k: c[k] for k in ("session", "turn")} for c in label["claims"]]
        assert label["fact_order"] == [0, 1] and len(row["required"]) == 2
        a, b = (row["history"][r["session"]]["turns"][r["turn"]]["content"] for r in row["required"])
        assert a == f"{person} {first} the {event} on {day}."
        assert label["claims"][0]["value"] == person
        if label["condition"] in ("direct", "unrelated"):
            assert b.startswith(f"{actor} {verb} {recipient} at the {event} on {day}.")
            assert row["expected"] == a + " " + b and label["claims"][1]["value"] == recipient
        else:
            assert row["expected"] is None and label["claims"][1]["value"] is None
        if label["condition"] == "withdrawn":
            assert "That statement was retracted" in b
        if label["condition"] == "reversed":
            assert b.startswith(f"{recipient} {verb} {actor} ")
        if label["condition"] == "unrelated":
            assert neighbor in b and f"did not {BASE[verb]}" in b
            assert b.startswith(f"{actor} {verb} {recipient} at the {event} on {day}. ")


def test_question_variants_only():
    bank, labels = generate(80519)
    groups = defaultdict(list)
    for row, label in zip(bank, labels, strict=True):
        groups[label["scenario"], label["condition"]].append((row, label))
    for group in groups.values():
        assert len(group) == 4
        normalized = []
        for row, label in group:
            q = row["question"]
            if label["intro"]:
                q = q.removeprefix(INTRODUCTIONS[label["scenario"]] + " ")
            if label["emphasis"]:
                q = q.replace(" actually ", " ")
            normalized.append((q, {k: v for k, v in row.items() if k not in ("id", "question")},
                               {k: v for k, v in label.items() if k not in ("id", "emphasis", "intro")}))
        assert all(item == normalized[0] for item in normalized)


def test_cli(tmp_path):
    script = Path(__file__).with_name("focus_bank.py")
    path = tmp_path / "labels.json"
    data = subprocess.check_output([sys.executable, str(script), "--seed", "80519", "--labels", str(path)])
    bank, labels = generate(80519)
    assert json.loads(data) == bank
    assert json.loads(path.read_text(encoding="utf-8")) == labels
