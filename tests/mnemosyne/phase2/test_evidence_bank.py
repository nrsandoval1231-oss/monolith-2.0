from collections import Counter
import json
from pathlib import Path
import subprocess
import sys

from evidence_bank import CONDITIONS, ROWS, generate


def test_controlled_evidence_pairs():
    bank, labels = generate(82703)
    assert len(bank) == len(labels) == len({r["id"] for r in bank}) == 48
    assert Counter((l["scenario"], l["condition"]) for l in labels) == {
        (i, c): 1 for i in range(8) for c in CONDITIONS}
    assert Counter(l["answerability"] for l in labels) == {"answerable": 24, "missing": 24}
    assert generate(82703) == (bank, labels)
    assert generate(82704) != (bank, labels)
    positions = {}
    for row, label in zip(bank, labels, strict=True):
        i, condition = label["scenario"], label["condition"]
        subject, question, a, b, v1, v2, equal, alternate, unrelated, denial, unresolved = ROWS[i]
        assert row["id"] == label["id"] and row["question"] == question and subject in question
        turns = row["history"][0]["turns"]
        assert turns[:3] == [
            dict(role="user", content="Keep the register."),
            dict(role="assistant", content="The register is open."),
            dict(role="user", content="The notebook has a plain cover.")]
        refs = [{k: c[k] for k in ("session", "turn")} for c in label["claims"]]
        assert row["required"] == refs and refs[0] != refs[1]
        assert positions.setdefault(i, refs) == refs
        texts = [turns[r["turn"]]["content"] for r in refs]
        challenge = dict(direct="", equal=equal, unrelated=unrelated,
                         alternate=alternate, denial=denial, unresolved=unresolved)[condition]
        assert texts == [a, b + (" " + challenge if challenge else "")]
        assert v1 in a and v2 in b
        if condition in ("direct", "equal", "unrelated"):
            assert row["expected"] == a + " " + b
            assert label["claims"][1]["value"] == v2
        else:
            assert row["expected"] is None and label["claims"][1]["value"] is None


def test_cli(tmp_path):
    script = Path(__file__).with_name("evidence_bank.py")
    path = tmp_path / "labels.json"
    output = subprocess.check_output([sys.executable, str(script), "--seed", "82703", "--labels", str(path)])
    bank, labels = generate(82703)
    assert json.loads(output) == bank
    assert json.loads(path.read_text(encoding="utf-8")) == labels
