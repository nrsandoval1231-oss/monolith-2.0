"""Checks for the independently authored film-archive transfer cohort."""
import json
import re
import subprocess
import sys
import unittest
from collections import Counter
from datetime import datetime
from pathlib import Path

from bank import KINDS
from transfer import authored, generate


class TransferTests(unittest.TestCase):
    def test_coverage_and_reproducibility(self):
        cases = generate()
        self.assertEqual(len(cases), 51)
        self.assertEqual(Counter(c["category"] for c in cases),
                         Counter({k: 3 for k in KINDS}))
        self.assertEqual(cases, generate(123, 51))
        self.assertNotEqual(cases, generate(124, 51))
        self.assertEqual(len(generate(4, 17)), 17)
        for count in (-1, 52):
            with self.assertRaises(ValueError):
                generate(1, count)
        out = subprocess.run([sys.executable, str(Path(__file__).with_name("transfer.py")),
                              "--seed", "123", "--count", "51"],
                             check=True, capture_output=True, text=True)
        self.assertEqual(json.loads(out.stdout), cases)

    def test_evidence_and_dates(self):
        for c in generate():
            with self.subTest(id=c["id"]):
                self.assertTrue(c["question"])
                self.assertEqual(c["expected"] is None, c["category"] in ("missing", "ambiguity"))
                dates = [datetime.fromisoformat(s["capturedAt"].replace("Z", "+00:00"))
                         for s in c["history"]]
                self.assertEqual(dates, sorted(dates))
                refs = [(r["session"], r["turn"]) for r in c["required"]]
                self.assertTrue(refs)
                self.assertEqual(len(refs), len(set(refs)))
                for session, turn in refs:
                    self.assertGreaterEqual(session, 0)
                    self.assertEqual(turn, 0)
                    self.assertTrue(c["history"][session]["turns"][turn]["content"])
                for session in c["history"]:
                    self.assertEqual({t["role"] for t in session["turns"]}, {"user", "assistant"})

    def test_numeric_answers_and_distractors(self):
        for c in generate():
            kind = c["category"]
            if kind not in ("quantity", "difference", "inventory", "elapsed"):
                continue
            refs = {r["session"] for r in c["required"]}
            lines = [c["history"][i]["turns"][0]["content"] for i in sorted(refs)]
            if kind == "elapsed":
                dates = [datetime.strptime(d, "%Y-%m-%d") for s in lines
                         for d in re.findall(r"\d{4}-\d\d-\d\d", s)]
                answer = abs((dates[1] - dates[0]).days)
            else:
                nums = [int(n) for s in lines for n in re.findall(r"\b\d+\b", s)]
                answer = sum(nums) if kind == "quantity" else abs(nums[0] - nums[1])
            self.assertEqual(str(answer), c["expected"])
            for i, session in enumerate(c["history"]):
                if i not in refs:
                    self.assertNotRegex(session["turns"][0]["content"], rf"\b{answer}\b")

    def test_speaker_provenance(self):
        for c in generate():
            if c["category"] == "speaker":
                r = c["required"][0]
                self.assertEqual(c["expected"], c["history"][r["session"]]["turns"][r["turn"]]["role"])

    def test_authored_cases_have_three_per_kind(self):
        self.assertEqual(Counter(row[0] for row in authored()), Counter({k: 3 for k in KINDS}))


if __name__ == "__main__":
    unittest.main()
