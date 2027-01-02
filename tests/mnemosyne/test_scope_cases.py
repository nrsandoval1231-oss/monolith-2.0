import json
import subprocess
import sys
import tempfile
import unittest
from collections import Counter, defaultdict
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from scope_cases import ROWS, STYLES, generate


class ScopeCasesTests(unittest.TestCase):
    def test_cross_and_qualifiers(self):
        bank, labels = generate(27411)
        self.assertEqual((bank, labels), generate(27411))
        self.assertNotEqual(bank, generate(27412)[0])
        self.assertEqual(len(bank), 48)
        self.assertEqual(len({r["id"] for r in bank}), 48)
        self.assertEqual(Counter((l["scenario"], l["style"], l["answerability"]) for l in labels),
                         Counter((i, s, a) for i in range(6) for s in STYLES
                                 for a in ("answerable", "missing")))
        histories, questions, pairs = {}, {}, defaultdict(dict)
        positions, speakers = Counter(), Counter()
        for row, label in zip(bank, labels):
            scenario, style, status = (label[k] for k in ("scenario", "style", "answerability"))
            self.assertEqual(row["id"], label["id"])
            self.assertEqual(histories.setdefault((scenario, status), row["history"]), row["history"])
            self.assertEqual(questions.setdefault((scenario, style), row["question"]), row["question"])
            pairs[scenario, style][status] = row
            self.assertEqual(len(row["required"]), 2)
            self.assertNotEqual(*[r["session"] for r in row["required"]])
            sources = []
            for i, (ref, claim, k) in enumerate(zip(row["required"], label["claims"], label["fact_order"])):
                self.assertEqual(ref, {n: claim[n] for n in ("session", "turn")})
                turn = row["history"][ref["session"]]["turns"][ref["turn"]]
                sources.append(turn["content"])
                if claim["value"] is None:
                    self.assertEqual(status, "missing")
                    positions[i] += 1
                    speakers[turn["role"]] += 1
                else:
                    self.assertIn(claim["value"], turn["content"])
                    self.assertIn(ROWS[scenario][0], turn["content"])
            self.assertEqual(row["expected"], None if status == "missing" else " ".join(sources))
        self.assertEqual(positions, {0: 12, 1: 12})
        self.assertEqual(speakers, {"user": 12, "assistant": 12})
        for (scenario, _), pair in pairs.items():
            a, m = (pair[k] for k in ("answerable", "missing"))
            changes = []
            for sa, sm in zip(a["history"], m["history"]):
                self.assertEqual(len(sa["turns"]), len(sm["turns"]))
                changes.extend((ta, tm) for ta, tm in zip(sa["turns"], sm["turns"]) if ta != tm)
            self.assertEqual(len(changes), 1)
            ta, tm = changes[0]
            entity, neighbor = ROWS[scenario][:2]
            self.assertEqual(tm["content"], ta["content"].replace(entity, neighbor) if scenario % 2 == 0
                             else ta["content"].replace("2024", "2023"))

    def test_cli(self):
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "labels.json"
            output = subprocess.check_output([sys.executable, str(Path(__file__).with_name("scope_cases.py")),
                                              "--seed", "27411", "--labels", str(path)])
            bank, labels = generate(27411)
            self.assertEqual(json.loads(output), bank)
            self.assertEqual(json.loads(path.read_text(encoding="utf-8")), labels)


if __name__ == "__main__":
    unittest.main()
