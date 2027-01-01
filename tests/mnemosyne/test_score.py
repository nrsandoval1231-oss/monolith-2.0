import json
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from generate import cases
from score import assess


class CaseTests(unittest.TestCase):
    def test_reproducible_and_unique(self):
        first = cases(19, 80)
        self.assertEqual(first, cases(19, 80))
        self.assertNotEqual(first, cases(20, 80))
        self.assertEqual(len({c["id"] for c in first}), 80)
        self.assertEqual(len({json.dumps(c["input"], sort_keys=True) for c in first}), 80)
        self.assertEqual(len({c["category"] for c in first}), 8)
        for c in first:
            ids = {n["id"] for n in c["input"]["notes"]}
            self.assertTrue(set(c["expected"]["evidence"]) <= ids)
        self.assertEqual(cases(0, 0), [])
        with self.assertRaises(ValueError):
            cases(0, -1)

    def test_strict_scoring_and_guardrails(self):
        expected = {"answer": "Avery", "evidence": ["n1", "n2"]}
        result = assess({"answer": "  AVERY ", "evidence": ["n2", "n1"]}, expected, "multi", 2)
        self.assertEqual(result["score"], 1)
        self.assertEqual(result["detail"]["latency_ms"], 2)
        result = assess({"answer": "Avery", "evidence": ["n1"]}, expected, "multi", 0)
        self.assertEqual(result["score"], 0)
        self.assertEqual(result["guardrails"]["incomplete"], 1)
        result = assess({"answer": "Avery", "evidence": ["n1", "n2", "n3"]}, expected, "multi", 0)
        self.assertEqual(result["guardrails"]["unsupported"], 1)
        result = assess({"answer": "Blair", "evidence": ["n1", "n2"]}, expected, "multi", 0)
        self.assertEqual(result["guardrails"]["unsupported"], 1)
        result = assess({"answer": None, "evidence": []}, expected, "multi", 0)
        self.assertEqual(result["guardrails"]["false_abstain"], 1)
        result = assess({"answer": None, "evidence": []}, {"answer": None, "evidence": []}, "missing", 0)
        self.assertEqual(result["score"], 1)

    def test_score_cli(self):
        dataset = cases(5, 1)
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "cases.json"
            path.write_text(json.dumps({"schema": "athena.cases.v1", "cases": dataset}), encoding="utf-8")
            request = {"schema": "athena.score-request.v1", "candidate": {"settings": {"reader": "symbolic", "order_weight": 0}},
                       "cases_file": str(path), "case_id": dataset[0]["id"], "repeat": 0}
            result = subprocess.run([sys.executable, str(Path(__file__).with_name("score.py"))],
                                    input=json.dumps(request), text=True, capture_output=True, check=True)
            payload = json.loads(result.stdout)
            self.assertEqual(payload["status"], "ok")
            self.assertEqual(set(payload["guardrails"]), {"unsupported", "incomplete", "false_abstain"})


if __name__ == "__main__":
    unittest.main()
