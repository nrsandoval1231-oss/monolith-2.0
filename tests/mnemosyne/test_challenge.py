import json
import subprocess
import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from challenge import KINDS, generate


class ChallengeTests(unittest.TestCase):
    def test_seed_and_coverage(self):
        bank = generate(12, 51)
        self.assertEqual(bank, generate(12, 51))
        self.assertNotEqual(bank, generate(13, 51))
        self.assertEqual(len(bank), 51)
        self.assertEqual({c["category"] for c in bank}, set(KINDS))
        self.assertEqual(len({c["id"] for c in bank}), 51)
        self.assertEqual(len({c["question"] for c in bank}), 51)

    def test_references_and_structure(self):
        for c in generate(23, 100):
            self.assertGreaterEqual(len(c["history"]), 2)
            refs = [(r["session"], r["turn"]) for r in c["required"]]
            self.assertEqual(len(refs), len(set(refs)))
            if c["expected"] is not None:
                self.assertTrue(refs)
            for s, t in refs:
                self.assertTrue(c["history"][s]["turns"][t]["content"])
            for session in c["history"]:
                for turn in session["turns"]:
                    self.assertIn(turn["role"], ("user", "assistant"))
                    self.assertTrue(turn["content"])

    def test_cli_utf8_json(self):
        script = Path(__file__).with_name("challenge.py")
        output = subprocess.check_output([sys.executable, str(script), "--seed", "7",
                                          "--count", "51"])
        self.assertEqual(json.loads(output.decode("utf-8")), generate(7, 51))

    def test_invalid_count(self):
        with self.assertRaises(ValueError):
            generate(1, 0)


if __name__ == "__main__":
    unittest.main()
