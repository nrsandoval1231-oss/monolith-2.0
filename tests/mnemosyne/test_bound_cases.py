import json
import subprocess
import sys
import tempfile
import unittest
from collections import Counter, defaultdict
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from bound_cases import CONDITIONS, ROWS, STYLES, generate


class BoundCasesTests(unittest.TestCase):
    def test_crossed_qualifiers(self):
        bank, labels = generate(44711)
        self.assertEqual((bank, labels), generate(44711))
        self.assertNotEqual(bank, generate(44712)[0])
        self.assertEqual(len(bank), 48)
        self.assertEqual(Counter((l["scenario"], l["style"], l["condition"]) for l in labels),
                         Counter((i, s, c) for i in range(6) for s in STYLES for c in CONDITIONS))
        histories, questions, present = {}, {}, {}
        positions, speakers = Counter(), Counter()
        for row, label in zip(bank, labels):
            i, style, condition = (label[k] for k in ("scenario", "style", "condition"))
            self.assertEqual(row["id"], label["id"])
            self.assertEqual(histories.setdefault((i, condition), row["history"]), row["history"])
            self.assertEqual(questions.setdefault((i, style), row["question"]), row["question"])
            self.assertEqual(row["expected"] is not None, condition == "present")
            self.assertEqual(len(row["required"]), 2)
            self.assertNotEqual(*[r["session"] for r in row["required"]])
            present[i, style, condition] = row
            for pos, (ref, claim, k) in enumerate(zip(row["required"], label["claims"], label["fact_order"])):
                self.assertEqual(ref, {n: claim[n] for n in ("session", "turn")})
                turn = row["history"][ref["session"]]["turns"][ref["turn"]]
                if claim["value"] is None:
                    if style == "direct":
                        positions[pos] += 1
                        speakers[turn["role"]] += 1
                else:
                    self.assertIn(claim["value"], turn["content"])
        self.assertEqual(positions, {0: 9, 1: 9})
        self.assertEqual(speakers, {"user": 9, "assistant": 9})
        for i in range(6):
            entity, neighbor, year = ROWS[i][:3]
            for style in STYLES:
                base = present[i, style, "present"]["history"]
                for condition in CONDITIONS[1:]:
                    other = present[i, style, condition]["history"]
                    diffs = [(a, b) for sa, sb in zip(base, other)
                             for a, b in zip(sa["turns"], sb["turns"]) if a != b]
                    self.assertEqual(len(diffs), 1)
                    a, b = diffs[0]
                    text = a["content"]
                    if condition in ("entity", "both"):
                        text = text.replace(entity, neighbor)
                    if condition in ("year", "both"):
                        text = text.replace(str(year), str(year - 1))
                    self.assertEqual(b, dict(role=a["role"], content=text))

    def test_cli(self):
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "labels.json"
            output = subprocess.check_output([sys.executable, str(Path(__file__).with_name("bound_cases.py")),
                                              "--seed", "44711", "--labels", str(path)])
            bank, labels = generate(44711)
            self.assertEqual(json.loads(output), bank)
            self.assertEqual(json.loads(path.read_text(encoding="utf-8")), labels)


if __name__ == "__main__":
    unittest.main()
