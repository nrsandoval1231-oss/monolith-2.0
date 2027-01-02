from collections import Counter, defaultdict
import json
from pathlib import Path
import subprocess
import sys

from calendar_bank import CONDITIONS, FORMATS, OLD, POSITIONS, ROWS, generate, place, render_day


def source(row, ref):
    return row["history"][ref["session"]]["turns"][ref["turn"]]["content"]


def test_calendar_factorial_and_evidence():
    bank, labels = generate(78241)
    assert len(bank) == len(labels) == len({r["id"] for r in bank}) == 192
    assert Counter((l["scenario"], l["condition"], l["question_format"], l["source_format"], l["position"])
                   for l in labels) == {(i, c, q, s, p): 1 for i in range(8) for c in CONDITIONS
                                        for q in FORMATS for s in FORMATS for p in POSITIONS}
    assert Counter(l["answerability"] for l in labels) == {"answerable": 128, "missing": 64}
    assert generate(78241) == (bank, labels)
    assert generate(78242) != (bank, labels)
    for row, label in zip(bank, labels, strict=True):
        i = label["scenario"]
        event, verb, person, day, _, _, value = ROWS[i]
        assert row["id"] == label["id"]
        assert row["question"].count("?") == row["question"].count(event) == 2
        assert row["question"].count(render_day(day, label["question_format"])) == 2
        assert label["fact_order"] == [0, 1]
        assert row["required"] == [{k: c[k] for k in ("session", "turn")} for c in label["claims"]]
        assert len(row["required"]) == 2
        assert label["claims"][0]["value"] == person
        sday = render_day(day, label["source_format"])
        assert source(row, row["required"][0]) == place(f"{person} {verb} the {event}", sday, label["position"])
        if label["condition"] == "missing":
            assert row["expected"] is None and label["claims"][1]["value"] is None
        else:
            assert label["claims"][1]["value"] == value
            assert row["expected"] == " ".join(source(row, ref) for ref in row["required"])
        if label["condition"] == "stale":
            stale = row["history"][2]["turns"][2]["content"]
            assert OLD[i] != value and OLD[i] in stale
            assert render_day("2017-01-02", label["source_format"]) in stale


def test_matched_calendar_cells():
    bank, labels = generate(78241)
    families = defaultdict(list)
    for row, label in zip(bank, labels, strict=True):
        day = ROWS[label["scenario"]][3]
        dates = (day, "2017-01-02")

        def normalize(value):
            if isinstance(value, dict):
                return {k: normalize(v) for k, v in value.items() if k != "id"}
            if isinstance(value, list):
                return [normalize(v) for v in value]
            if not isinstance(value, str):
                return value
            for iso in dates:
                value = value.replace(render_day(iso, "named"), iso)
            parts = value.split(". ")
            for j, part in enumerate(parts):
                for iso in dates:
                    prefix = f"On {iso}, "
                    if part.startswith(prefix):
                        clause = part[len(prefix):]
                        if clause.startswith("the "):
                            clause = "The " + clause[4:]
                        if clause.endswith("."):
                            clause = clause[:-1] + f" on {iso}."
                        else:
                            clause += f" on {iso}"
                        part = clause
                parts[j] = part
            return ". ".join(parts)

        normalized_label = {k: v for k, v in label.items()
                            if k not in ("id", "question_format", "source_format", "position")}
        families[label["family"]].append((normalize(row), normalized_label))
    assert len(families) == 24
    for group in families.values():
        assert len(group) == 8
        assert all(item == group[0] for item in group)

def test_cli(tmp_path):
    script = Path(__file__).with_name("calendar_bank.py")
    labels_path = tmp_path / "labels.json"
    output = subprocess.check_output([sys.executable, str(script), "--seed", "78241", "--labels", str(labels_path)])
    bank, labels = generate(78241)
    assert json.loads(output) == bank
    assert json.loads(labels_path.read_text(encoding="utf-8")) == labels
