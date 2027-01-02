import json
import subprocess
import sys
import tempfile
import unittest
from collections import Counter
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from fact_bank import CONDITIONS, ROWS, generate


class FactBankTests(unittest.TestCase):
    def test_crossed_routes(self):
        bank, labels = generate(59631)
        self.assertEqual((bank, labels), generate(59631))
        self.assertNotEqual(bank, generate(59632)[0])
        self.assertEqual(len(bank), 48)
        self.assertEqual(Counter((l["scenario"], l["condition"]) for l in labels),
                         Counter((i, c) for i in range(8) for c in CONDITIONS))
        groups = {}
        for row, label in zip(bank, labels, strict=True):
            i, c = label["scenario"], label["condition"]
            groups[i, c] = row
            self.assertEqual(row["id"], label["id"])
            self.assertEqual(set(row), {"id", "category", "question", "history", "expected", "required"})
            self.assertEqual(label["count"], 1 if c == "single" else 2)
            self.assertEqual(label["answerability"] == "answerable", row["expected"] is not None)
            refs = row["required"]
            self.assertEqual(len(refs), 2 if c in ("separate_two", "separate_duplicate") else 1)
            texts = [row["history"][r["session"]]["turns"][r["turn"]]["content"] for r in refs]
            self.assertEqual(len(set((r["session"], r["turn"]) for r in refs)), len(refs))
            _, first, second, a, b, repeat = ROWS[i]
            self.assertIn(first, row["question"])
            self.assertEqual(second in row["question"], c != "single")
            self.assertEqual(texts, {
                "shared_two": [a + " " + b], "separate_two": [a, b],
                "shared_duplicate": [a + " " + repeat],
                "separate_duplicate": [a, repeat], "missing_second": [a], "single": [a],
            }[c])
            self.assertEqual(row["expected"], "; ".join(texts) if c in
                             ("shared_two", "separate_two", "single") else None)
            self.assertEqual(bool(label["claims"][-1]["sources"]),
                             c in ("shared_two", "separate_two", "single"))
            for claim in label["claims"]:
                self.assertTrue(all(ref in refs for ref in claim["sources"]))
        for i in range(8):
            self.assertEqual(len({groups[i, c]["question"] for c in CONDITIONS if c != "single"}), 1)

    def test_cli_separates_labels(self):
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "labels.json"
            output = subprocess.check_output([sys.executable, str(Path(__file__).with_name("fact_bank.py")),
                                              "--seed", "59631", "--labels", str(path)])
            bank, labels = generate(59631)
            self.assertEqual(json.loads(output), bank)
            self.assertEqual(json.loads(path.read_text(encoding="utf-8")), labels)


if __name__ == "__main__":
    unittest.main()
