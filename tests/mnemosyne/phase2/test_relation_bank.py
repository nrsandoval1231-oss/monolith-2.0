import json
import subprocess
import sys
import tempfile
import unittest
from collections import Counter
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from relation_bank import CONDITIONS, ROWS, generate


class RelationBankTests(unittest.TestCase):
    def test_crossed_routes(self):
        bank, labels = generate(60219)
        self.assertEqual((bank, labels), generate(60219))
        self.assertNotEqual(bank, generate(60220)[0])
        self.assertEqual(len(bank), 48)
        self.assertEqual(Counter((l["scenario"], l["condition"]) for l in labels),
                         Counter((i, c) for i in range(8) for c in CONDITIONS))
        questions = {}
        for row, label in zip(bank, labels, strict=True):
            i, c = label["scenario"], label["condition"]
            _, first, second, a, b, repeat, reverse = ROWS[i]
            self.assertEqual(row["id"], label["id"])
            self.assertEqual(set(row), {"id", "category", "question", "history", "expected", "required"})
            self.assertIn(first, row["question"])
            self.assertEqual(second in row["question"], c != "single")
            if c != "single":
                self.assertEqual(questions.setdefault(i, row["question"]), row["question"])
            refs = row["required"]
            self.assertEqual(len(refs), 2 if c in ("separate_two", "separate_duplicate") else 1)
            texts = [row["history"][r["session"]]["turns"][r["turn"]]["content"] for r in refs]
            self.assertEqual(texts, {
                "shared_two": [a + " " + b], "separate_two": [a, b],
                "shared_duplicate": [a + " " + repeat], "separate_duplicate": [a, repeat],
                "missing_second": [a], "single": [a],
            }[c])
            for session in row["history"]:
                self.assertIn(reverse, session["turns"][0]["content"])
                self.assertNotIn(reverse, session["turns"][2]["content"])
            answerable = c in ("shared_two", "separate_two", "single")
            self.assertEqual(row["expected"], "; ".join(texts) if answerable else None)
            self.assertEqual(label["answerability"], "answerable" if answerable else "missing")
            self.assertEqual(label["count"], 1 if c == "single" else 2)
            for claim in label["claims"]:
                self.assertTrue(all(ref in refs for ref in claim["sources"]))

    def test_cli_separates_labels(self):
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "labels.json"
            output = subprocess.check_output([sys.executable, str(Path(__file__).with_name("relation_bank.py")),
                                              "--seed", "60219", "--labels", str(path)])
            bank, labels = generate(60219)
            self.assertEqual(json.loads(output), bank)
            self.assertEqual(json.loads(path.read_text(encoding="utf-8")), labels)


if __name__ == "__main__":
    unittest.main()
