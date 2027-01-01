import json
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest
from paired import measure
from window import window


class PairTest(unittest.TestCase):
    def test_match_without_evidence_is_a_failure(self):
        with TemporaryDirectory() as folder:
            path = Path(folder)/"bank.json"
            settings = {"slots":"adaptive"}
            case = {"id":"example", "input":[{"settings":settings, "pairs":[[True, False], [False, True], [True, True]]}]}
            path.write_text(json.dumps({"schema":"athena.cases.v1", "cases":[case]}))
            request = {"cases_file":str(path), "schema":"athena.score-request.v1",
                       "case_id":"example", "candidate":{"settings":settings}}
            result = measure(request)
            self.assertEqual(result["score"], 1/3)
            self.assertEqual(result["guardrails"]["missing_evidence"], 1/3)
            request["candidate"]["settings"] = {"slots":"absent"}
            with self.assertRaises(ValueError):
                measure(request)

    def test_state_and_revision(self):
        self.assertEqual(window("Who currently manages dispatch?", []), 3)
        self.assertEqual(window("Who manages dispatch?", ["A new lead replaced the first."]), 3)
        self.assertEqual(window("How many items were shipped?", ["A carton held eight."]), 2)
