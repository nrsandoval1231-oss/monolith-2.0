import json
import re
import subprocess
import sys
import tempfile
import unittest
from collections import Counter
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from rolebind_cases import CONDITIONS, ROWS, STYLES, generate


class RolebindCasesTests(unittest.TestCase):
    def test_crossed_binding(self):
        bank, labels = generate(59573)
        self.assertEqual((bank, labels), generate(59573))
        self.assertNotEqual(bank, generate(59574)[0])
        self.assertEqual(len(bank), 48)
        self.assertEqual(Counter((l["scenario"], l["style"], l["condition"]) for l in labels),
                         Counter((i, s, c) for i in range(6) for s in STYLES for c in CONDITIONS))
        groups, histories = {}, {}
        positions, speakers = Counter(), Counter()
        for row, label in zip(bank, labels):
            i, s, c = (label[k] for k in ("scenario", "style", "condition"))
            groups[i, s, c] = row
            self.assertEqual(histories.setdefault((i, c), row["history"]), row["history"])
            self.assertEqual(row["id"], label["id"])
            self.assertEqual(row["expected"] is not None, c == "present")
            self.assertEqual(len(row["required"]), 2)
            self.assertNotEqual(*[r["session"] for r in row["required"]])
            for pos, (ref, claim) in enumerate(zip(row["required"], label["claims"])):
                self.assertEqual(ref, {k: claim[k] for k in ("session", "turn")})
                turn = row["history"][ref["session"]]["turns"][ref["turn"]]
                if claim["value"] is None and s == "upper" and c == "year":
                    positions[pos] += 1
                    speakers[turn["role"]] += 1
                elif claim["value"] is not None:
                    self.assertIn(claim["value"], turn["content"])
        self.assertEqual(positions, {0: 3, 1: 3})
        self.assertEqual(speakers, {"user": 3, "assistant": 3})
        for i, (entity, neighbor, year, report, *_) in enumerate(ROWS):
            self.assertEqual(groups[i, "upper", "present"]["question"][1:],
                             groups[i, "lower", "present"]["question"][1:])
            for s in STYLES:
                base = groups[i, s, "present"]
                for c in CONDITIONS[1:]:
                    other = groups[i, s, c]
                    self.assertEqual(base["question"], other["question"])
                    self.assertEqual(base["required"], other["required"])
                    diffs = [(a, b) for x, y in zip(base["history"], other["history"])
                             for a, b in zip(x["turns"], y["turns"]) if a != b]
                    self.assertEqual(len(diffs), 1)
                    a, b = diffs[0]
                    expected = a["content"]
                    if c in ("entity", "both"):
                        expected = expected.replace(entity, neighbor)
                    if c in ("year", "both"):
                        expected = expected.replace(str(year), str(year - 1))
                    self.assertEqual(b, dict(role=a["role"], content=expected))
                if i < 4:
                    self.assertTrue(any(f"The {report} " in t["content"] and str(year) in t["content"]
                                        for h in base["history"] for t in h["turns"]))

    def test_cli(self):
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "labels.json"
            output = subprocess.check_output([sys.executable, str(Path(__file__).with_name("rolebind_cases.py")),
                                              "--seed", "59573", "--labels", str(path)])
            bank, labels = generate(59573)
            self.assertEqual(json.loads(output), bank)
            self.assertEqual(json.loads(path.read_text(encoding="utf-8")), labels)


if __name__ == "__main__":
    unittest.main()
