import json
from pathlib import Path
import sys
import unittest
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).parent))
import compose


def lines(*texts):
    return [{"text": text, "date": "2026-01-01", "speaker": "user"} for text in texts]


def step(claim, ids, deps=()):
    return {"claim": claim, "lines": ids, "depends_on": list(deps)}


class ComposeTests(unittest.TestCase):
    def test_directed_time(self):
        history = lines("Departure was at 9:15 am.", "Arrival was at 10:45 am.")
        with patch.object(compose, "request") as call:
            result = compose.compose("How many minutes from departure to arrival?", history)
        self.assertEqual(result, {"answer": "90", "evidence": [0, 1], "tokens": 0})
        call.assert_not_called()
        self.assertIsNone(compose.exact("How many minutes from arrival to departure?", history))

    def test_dated_overnight(self):
        history = lines("Departure was 2026-01-01 at 11:30 pm.",
                        "Arrival was 2026-01-02 at 12:15 am.")
        self.assertEqual(compose.exact("How many minutes from departure to arrival?", history)["answer"], "45")

    def test_counts_and_ambiguity(self):
        history = lines("Hall A has 12 chairs.", "Hall B has 8 chairs.")
        self.assertEqual(compose.exact("How many chairs do Hall A and Hall B have in total?", history)["answer"], "20")
        self.assertEqual(compose.exact("What is the difference between Hall A and Hall B chairs?", history)["answer"], "4")
        self.assertIsNone(compose.exact("How many chairs in total?", history))
        self.assertIsNone(compose.exact("How many chairs do Hall A and Hall B have in total?",
                                        history + lines("Correction: Hall A has 9 chairs.")))

    def test_proof_graph_and_usage(self):
        proposal = {"answer": "Dana", "steps": [
            step("Unrelated", [2]), step("Luis assigned", [0]),
            step("Dana manages Luis", [1]), step("Dana", [1], [1, 2])]}
        history = lines("Luis was assigned.", "Dana manages Luis.", "Other.")
        with patch.object(compose, "request", return_value=(proposal, 42)) as call:
            result = compose.compose("Who manages the assignee?", history)
        self.assertEqual(result, {"answer": "Dana", "evidence": [0, 1], "tokens": 42})
        self.assertEqual(call.call_count, 1)
        self.assertEqual(call.call_args.args[1]["excerpts"][1]["id"], 1)

    def test_invalid_and_abstention(self):
        history = lines("Something.")
        for proposal in [None, {"answer": None, "steps": [step("x", [0])]},
                         {"answer": "X", "steps": [step("x", [0], [0])]},
                         {"answer": "X", "steps": [step("x", [True])]}]:
            with self.subTest(proposal=proposal), patch.object(compose, "request", return_value=(proposal, 3)):
                self.assertTrue(compose.compose("Who?", history)["invalid"])
        with patch.object(compose, "request", return_value=({"answer": None, "steps": []}, 4)):
            self.assertEqual(compose.compose("Who?", history), {"answer": None, "evidence": [], "tokens": 4})


if __name__ == "__main__":
    unittest.main()
