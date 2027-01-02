import json
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from claims import SCENES, generate


class ClaimsTests(unittest.TestCase):
    def test_coverage_and_reproducibility(self):
        bank, labels = generate(9183)
        self.assertEqual((bank, labels), generate(9183))
        self.assertNotEqual(bank, generate(9184)[0])
        self.assertEqual(len(bank), 24)
        self.assertEqual(len({r["question"] for r in bank}), 24)
        self.assertEqual(len({r["id"] for r in bank}), 24)
        self.assertEqual(sum(r["expected"] is None for r in bank), 8)
        self.assertEqual([len(rows) for _, rows in SCENES], [6] * 4)

    def test_labels_point_to_distinct_supporting_turns(self):
        bank, labels = generate(9183)
        for row, label in zip(bank, labels):
            self.assertEqual(row["id"], label["id"])
            self.assertEqual(len(label["claims"]), 2)
            self.assertEqual(set(row), {"id", "category", "question", "history",
                                        "expected", "required"})
            values = []
            for claim, ref in zip(label["claims"], row["required"]):
                self.assertEqual(ref, {k: claim[k] for k in ("session", "turn")})
                turn = row["history"][claim["session"]]["turns"][claim["turn"]]
                value = claim["value"]
                if value is not None:
                    self.assertIn(value, turn["content"])
                    occurrences = sum(value in t["content"] for s in row["history"]
                                      for t in s["turns"])
                    self.assertEqual(occurrences, 1)
                    values.append(value)
            self.assertNotEqual(row["required"][0]["session"], row["required"][1]["session"])
            self.assertFalse(any(a in b for a in values for b in values if a != b))
            self.assertEqual(row["expected"], "; ".join(values) + "." if len(values) == 2 else None)

    def test_cli_separates_labels(self):
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "labels.json"
            output = subprocess.check_output([sys.executable, str(Path(__file__).with_name("claims.py")),
                                              "--seed", "9183", "--labels", str(path)])
            bank, labels = generate(9183)
            self.assertEqual(json.loads(output), bank)
            self.assertEqual(json.loads(path.read_text(encoding="utf-8")), labels)


if __name__ == "__main__":
    unittest.main()
