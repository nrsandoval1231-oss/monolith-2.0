from collections import Counter, defaultdict
import json
from pathlib import Path
import subprocess
import sys

from lineage_bank import CONDITIONS, ROWS, generate


def test_lineage_balance_and_sources():
    bank, labels = generate(82703)
    assert len(bank) == len(labels) == len({r["id"] for r in bank}) == 48
    assert Counter((l["scenario"], l["condition"]) for l in labels) == {
        (i, c): 1 for i in range(8) for c in CONDITIONS}
    assert Counter(l["answerability"] for l in labels) == {"answerable": 24, "missing": 24}
    assert generate(82703) == (bank, labels)
    assert generate(82704) != (bank, labels)
    pairs = defaultdict(dict)
    for row, label in zip(bank, labels, strict=True):
        event, scheduler, scheduled, day, verb, actor, recipient, base = ROWS[label["scenario"]]
        assert row["id"] == label["id"]
        assert row["question"].count("?") == 2
        assert scheduled in row["question"] and day in row["question"]
        assert f"Whom did {actor} {base}" in row["question"] and recipient not in row["question"]
        assert row["required"] == [{k: c[k] for k in ("session", "turn")} for c in label["claims"]]
        assert label["fact_order"] == [0, 1]
        a, b = (row["history"][r["session"]]["turns"][r["turn"]]["content"] for r in row["required"])
        assert a == f"{scheduler} scheduled the {event} on {scheduled}."
        assert label["claims"][0]["value"] == scheduler
        condition = label["condition"]
        if condition in ("direct", "other_turn", "reinstated"):
            assert row["expected"] == a + " " + b and label["claims"][1]["value"] == recipient
        else:
            assert row["expected"] is None and label["claims"][1]["value"] is None
        if condition == "other_turn":
            ref = row["required"][1]
            turns = row["history"][ref["session"]]["turns"]
            assert turns[2]["role"] == turns[4]["role"] == turns[6]["role"]
            assert "equipment booking" in turns[4]["content"] and "withdraw" in turns[6]["content"]
        if condition == "reinstated":
            assert "reinstated as accurate" in b
        if condition == "not_restored":
            assert "never reinstated" in b
        if condition == "false_reporter":
            assert "That attribution was false." in b
        pairs[label["scenario"]][condition] = b
    for pair in pairs.values():
        assert pair["direct"] == pair["other_turn"]


def test_cli(tmp_path):
    script = Path(__file__).with_name("lineage_bank.py")
    path = tmp_path / "labels.json"
    data = subprocess.check_output([sys.executable, str(script), "--seed", "82703", "--labels", str(path)])
    bank, labels = generate(82703)
    assert json.loads(data) == bank
    assert json.loads(path.read_text(encoding="utf-8")) == labels
