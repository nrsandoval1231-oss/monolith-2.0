from collections import Counter, defaultdict
import json
from pathlib import Path
import subprocess
import sys

from adjunct_bank import CONDITIONS, ROWS, STYLES, generate, place


def source(row, ref):
    return row["history"][ref["session"]]["turns"][ref["turn"]]["content"]


def test_balance_and_order():
    bank, labels = generate(77113)
    assert len(bank) == len(labels) == len({r["id"] for r in bank}) == 48
    assert Counter((l["scenario"], l["condition"], l["style"]) for l in labels) == {
        (i, c, s): 1 for i in range(8) for c in CONDITIONS for s in STYLES}
    assert Counter(l["answerability"] for l in labels) == {"answerable": 32, "missing": 16}
    assert generate(77113) == (bank, labels)
    assert generate(77114) != (bank, labels)
    for row, label in zip(bank, labels, strict=True):
        event, verb, person, day, _, _, value = ROWS[label["scenario"]]
        assert row["id"] == label["id"]
        assert row["question"].count("?") == row["question"].count(event) == 2
        assert row["question"].count(day) == 2
        assert label["fact_order"] == [0, 1]
        assert row["required"] == [{k: c[k] for k in ("session", "turn")} for c in label["claims"]]
        assert len(row["required"]) == 2
        assert label["claims"][0]["value"] == person
        assert source(row, row["required"][0]) == place(f"{person} {verb} the {event}", day, label["style"])
        if label["condition"] == "missing":
            assert row["expected"] is None and label["claims"][1]["value"] is None
        else:
            assert label["claims"][1]["value"] == value
            assert row["expected"] == " ".join(source(row, ref) for ref in row["required"])
        if label["condition"] == "other_relation":
            assert len(row["history"]) == 3


def test_placement_is_only_content_difference():
    bank, labels = generate(77113)
    pairs = defaultdict(dict)
    for row, label in zip(bank, labels, strict=True):
        pairs[label["pair_id"]][label["style"]] = row, label
    assert len(pairs) == 24
    for pair in pairs.values():
        leading, ll = pair["leading"]
        trailing, tl = pair["trailing"]
        assert leading["question"] == trailing["question"]
        assert {k: v for k, v in ll.items() if k not in ("id", "style")} == {
            k: v for k, v in tl.items() if k not in ("id", "style")}
        day = ROWS[ll["scenario"]][3]
        for a, b in zip(leading["history"], trailing["history"], strict=True):
            assert a["capturedAt"] == b["capturedAt"]
            for x, y in zip(a["turns"], b["turns"], strict=True):
                assert x["role"] == y["role"]
                if x["content"].startswith(f"On {day}, "):
                    clause = x["content"][len(f"On {day}, "):-1]
                    assert y["content"] == clause[0].upper() + clause[1:] + f" on {day}."
                else:
                    assert x["content"] == y["content"]


def test_cli(tmp_path):
    script = Path(__file__).with_name("adjunct_bank.py")
    labels_path = tmp_path / "labels.json"
    output = subprocess.check_output([sys.executable, str(script), "--seed", "77113", "--labels", str(labels_path)])
    bank, labels = generate(77113)
    assert json.loads(output) == bank
    assert json.loads(labels_path.read_text(encoding="utf-8")) == labels
