import json
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from span_cases import ROWS, generate


class SpanCasesTests(unittest.TestCase):
    def test_reproducible_and_fresh(self):
        bank, labels = generate(89419)
        self.assertEqual((bank, labels), generate(89419))
        self.assertNotEqual(bank, generate(89420)[0])
        self.assertEqual(len(ROWS), 24)
        self.assertEqual(len({r["id"] for r in bank}), 24)
        self.assertEqual(len({r["question"] for r in bank}), 24)
        self.assertEqual(sum(r["expected"] is None for r in bank), 4)

    def test_metadata_points_to_distinct_source_turns(self):
        bank, labels = generate(89419)
        for row, label in zip(bank, labels):
            self.assertEqual(set(row), {"id", "category", "question", "history", "expected", "required"})
            self.assertEqual(row["id"], label["id"])
            self.assertEqual(len(row["required"]), 2)
            self.assertEqual(len(label["claims"]), 2)
            self.assertNotEqual(*[r["session"] for r in row["required"]])
            for session in row["history"]:
                self.assertGreater(len(session["turns"]), 1)
                self.assertEqual({t["role"] for t in session["turns"]}, {"user", "assistant"})
            sources = []
            for ref, claim in zip(row["required"], label["claims"]):
                self.assertEqual(ref, {k: claim[k] for k in ("session", "turn")})
                turn = row["history"][ref["session"]]["turns"][ref["turn"]]
                sources.append(turn["content"])
                if claim["value"] is not None:
                    self.assertIn(claim["value"], turn["content"])
            if row["expected"] is not None:
                self.assertEqual(row["expected"], " ".join(sources))
                self.assertTrue(all(c["value"] is not None for c in label["claims"]))
            else:
                self.assertEqual(sum(c["value"] is None for c in label["claims"]), 1)

    def test_cli_separates_labels(self):
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "labels.json"
            output = subprocess.check_output([sys.executable, str(Path(__file__).with_name("span_cases.py")),
                                              "--seed", "89419", "--labels", str(path)])
            bank, labels = generate(89419)
            self.assertEqual(json.loads(output), bank)
            self.assertEqual(json.loads(path.read_text(encoding="utf-8")), labels)


if __name__ == "__main__":
    unittest.main()
