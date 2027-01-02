"""Structural and semantic checks for the synthetic development bank."""
import json
import re
import subprocess
import sys
import unittest
from collections import Counter
from datetime import datetime
from pathlib import Path

from bank import KINDS, generate


class BankTests(unittest.TestCase):
    def test_reproducible_balanced_and_cli(self):
        cases = generate(123, 96)
        self.assertEqual(cases, generate(123, 96))
        self.assertNotEqual(cases, generate(124, 96))
        self.assertEqual(len({c["id"] for c in cases}), 96)
        counts = Counter(c["category"] for c in cases)
        self.assertEqual(set(counts), set(KINDS))
        self.assertLessEqual(max(counts.values()) - min(counts.values()), 1)
        result = subprocess.run([sys.executable, str(Path(__file__).with_name("bank.py")),
                                 "--seed", "123", "--count", "96"],
                                capture_output=True, text=True, check=True)
        self.assertEqual(json.loads(result.stdout), cases)
        self.assertEqual(generate(1, 0), [])
        with self.assertRaises(ValueError):
            generate(1, -1)

    def test_shape_and_evidence(self):
        for case in generate(711, 250):
            with self.subTest(id=case["id"]):
                self.assertEqual(set(case), {"id", "category", "question", "history",
                                             "expected", "required"})
                dates = []
                refs = set()
                for session in case["history"]:
                    stamp = session["capturedAt"]
                    self.assertRegex(stamp, r"^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$")
                    dates.append(datetime.fromisoformat(stamp.replace("Z", "+00:00")))
                    for turn in session["turns"]:
                        self.assertIn(turn["role"], ("user", "assistant"))
                        self.assertTrue(turn["content"])
                self.assertEqual(dates, sorted(dates))
                for ref in case["required"]:
                    self.assertEqual(set(ref), {"session", "turn"})
                    loc = (ref["session"], ref["turn"])
                    self.assertNotIn(loc, refs)
                    refs.add(loc)
                    self.assertGreaterEqual(loc[0], 0)
                    self.assertGreaterEqual(loc[1], 0)
                    self.assertTrue(case["history"][loc[0]]["turns"][loc[1]]["content"])
                self.assertTrue(refs)
                self.assertTrue(case["expected"] is None or isinstance(case["expected"], str))
                self.assertEqual(case["expected"] is None, case["category"] in ("ambiguity", "missing"))

    def test_arithmetic_and_date_answers(self):
        for case in generate(887, 400):
            kind = case["category"]
            evidence = [case["history"][r["session"]]["turns"][r["turn"]]["content"]
                        for r in case["required"]]
            numbers = [int(n) for line in evidence for n in re.findall(r"\b\d+\b", line)]
            if kind == "quantity":
                self.assertEqual(int(case["expected"]), sum(numbers))
            elif kind in ("difference", "inventory"):
                self.assertEqual(int(case["expected"]), abs(numbers[0] - numbers[1]))
            elif kind == "elapsed":
                dates = [datetime.strptime(d, "%Y-%m-%d") for line in evidence
                         for d in re.findall(r"\d{4}-\d\d-\d\d", line)]
                self.assertEqual(int(case["expected"]), abs((dates[1] - dates[0]).days))

    def test_join_correction_and_speaker(self):
        seen_roles = set()
        for case in generate(901, 400):
            evidence = [case["history"][r["session"]]["turns"][r["turn"]]
                        for r in case["required"]]
            if case["category"] in ("chain", "updated_chain", "reservation", "correction"):
                self.assertIn(case["expected"], evidence[-1]["content"])
            if case["category"] == "speaker":
                self.assertEqual(case["expected"], evidence[0]["role"])
                seen_roles.add(case["expected"])
        self.assertEqual(seen_roles, {"user", "assistant"})


if __name__ == "__main__":
    unittest.main()
