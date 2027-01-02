import json
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from claim_transfer import ROWS, generate


class ClaimTransferTests(unittest.TestCase):
    def test_independent_coverage(self):
        bank, labels = generate(9183)
        self.assertEqual((bank, labels), generate(9183))
        self.assertNotEqual(bank, generate(9184)[0])
        self.assertEqual(len(bank), 16)
        self.assertEqual(len({row["question"] for row in bank}), 16)
        self.assertEqual(len({row["id"] for row in bank}), 16)
        self.assertEqual(len({row[0] for row in ROWS}), 4)
        self.assertEqual(sum(row["expected"] is None for row in bank), 4)
        self.assertTrue(any(len(s["turns"]) == 1 for row in bank for s in row["history"]))
        self.assertEqual({t["role"] for row in bank for s in row["history"]
                          for t in s["turns"]}, {"user", "assistant"})
        values = [c["value"] for label in labels for c in label["claims"]]
        self.assertEqual(values.count(None), 4)
        self.assertEqual(values.count("null"), 1)

    def test_source_coordinates(self):
        bank, labels = generate(9183)
        corrections = 0
        for row, label in zip(bank, labels):
            self.assertEqual(row["id"], label["id"])
            self.assertEqual(set(row), {"id", "category", "question", "history",
                                        "expected", "required"})
            self.assertIn(" and ", row["question"])
            self.assertEqual(len(label["claims"]), 2)
            coords = []
            for claim, ref in zip(label["claims"], row["required"]):
                self.assertEqual(ref, {k: claim[k] for k in ("session", "turn")})
                coords.append((claim["session"], claim["turn"]))
                turn = row["history"][claim["session"]]["turns"][claim["turn"]]
                if claim["value"] is not None:
                    self.assertIn(claim["value"], turn["content"])
                else:
                    self.assertIn("gives no answer", turn["content"])
                corrections += turn["content"].startswith("Correction.")
            self.assertNotEqual(coords[0], coords[1])
            values = [c["value"] for c in label["claims"]]
            if None in values:
                self.assertIsNone(row["expected"])
            else:
                self.assertTrue(all(v in row["expected"] for v in values))
        self.assertEqual(corrections, 4)

    def test_cli(self):
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "labels.json"
            output = subprocess.check_output([
                sys.executable, str(Path(__file__).with_name("claim_transfer.py")),
                "--seed", "9183", "--labels", str(path)])
            bank, labels = generate(9183)
            self.assertEqual(json.loads(output), bank)
            self.assertEqual(json.loads(path.read_text(encoding="utf-8")), labels)


if __name__ == "__main__":
    unittest.main()
