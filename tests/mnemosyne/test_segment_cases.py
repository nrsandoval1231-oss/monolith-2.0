import json
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from segment_cases import ROWS, generate


class SegmentCasesTests(unittest.TestCase):
    def test_reproducible_and_distinct(self):
        bank, labels = generate(731903)
        self.assertEqual((bank, labels), generate(731903))
        self.assertNotEqual(bank, generate(731904)[0])
        self.assertEqual(len(ROWS), 20)
        self.assertEqual(len({row["id"] for row in bank}), 20)
        self.assertEqual(len({row["question"] for row in bank}), 20)
        self.assertEqual(sum(row["expected"] is None for row in bank), 4)

    def test_sources_and_corrections(self):
        bank, labels = generate(731903)
        for row, label in zip(bank, labels):
            self.assertEqual(set(row), {"id", "category", "question", "history", "expected", "required"})
            self.assertEqual(row["id"], label["id"])
            self.assertEqual(len(row["required"]), 2)
            self.assertEqual(len(label["claims"]), 2)
            self.assertNotEqual(*[ref["session"] for ref in row["required"]])
            sources = []
            for ref, claim in zip(row["required"], label["claims"]):
                self.assertEqual(ref, {key: claim[key] for key in ("session", "turn")})
                turns = row["history"][ref["session"]]["turns"]
                self.assertGreater(len(turns), 3)
                self.assertEqual({turn["role"] for turn in turns}, {"user", "assistant"})
                content = turns[ref["turn"]]["content"]
                sources.append(content)
                if claim["value"] is not None:
                    self.assertIn(claim["value"], content)
            if row["expected"] is None:
                self.assertEqual(sum(c["value"] is None for c in label["claims"]), 1)
            else:
                self.assertEqual(row["expected"], " ".join(sources))
                self.assertTrue(all(c["value"] is not None for c in label["claims"]))
        self.assertTrue(any("That earlier value needs correction." in turn["content"]
                            for row in bank for session in row["history"] for turn in session["turns"]))

    def test_cli_and_controls(self):
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "labels.json"
            output = subprocess.check_output([sys.executable, str(Path(__file__).with_name("segment_cases.py")),
                                              "--seed", "731903", "--labels", str(path)])
            bank, labels = generate(731903)
            self.assertEqual(json.loads(output), bank)
            self.assertEqual(json.loads(path.read_text(encoding="utf-8")), labels)
        controls = json.loads((Path(__file__).parent / "phase2" / "single-questions.json").read_text(encoding="utf-8"))
        self.assertEqual(len(controls), 16)
        self.assertEqual(len(set(controls)), 16)
        self.assertTrue(all(isinstance(control, str) and "?" in control for control in controls))


if __name__ == "__main__":
    unittest.main()
