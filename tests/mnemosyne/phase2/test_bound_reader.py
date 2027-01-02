"""Offline checks for conservative post-selection bounds."""
import unittest
from unittest.mock import Mock

from bound_reader import _year_conflict, read_bound


class BoundReaderTests(unittest.TestCase):
    def setUp(self):
        self.lines = [
            {"text": "Atlas launched in 2024.", "date": "2024-01-01", "speaker": "Owner"},
            {"text": "Birch launched in 2023.", "date": "2023-01-01", "speaker": "Owner"},
        ]

    def infer(self, *ids):
        return Mock(return_value={"count": len(ids), "slots": [
            {"status": "supported", "id": i} for i in ids], "tokens": 17})

    def test_year_veto_and_ambiguity(self):
        self.assertTrue(_year_conflict("What launched in 2024?", self.lines[1]["text"]))
        for q in ("What launched in 2023 or 2024?", "What launched after 2024?",
                  "What launched in 2023-2024?"):
            self.assertFalse(_year_conflict(q, self.lines[1]["text"]))
        self.assertFalse(_year_conflict("What launched in 2024?", "It moved from 2023 to 2024."))
        self.assertFalse(_year_conflict("What launched in 2024?", "It launched."))

    def test_entity_conflict_requires_competitor_evidence(self):
        q = "When did Atlas launch?"
        result = read_bound("bound", q, self.lines, self.infer(1))
        self.assertEqual(result, {"answer": None, "evidence": [], "tokens": 17})
        self.assertEqual(read_bound("yearcheck", q, self.lines, self.infer(1))["evidence"], [1])
        self.assertEqual(read_bound("bound", q, self.lines, self.infer(0))["evidence"], [0])
        self.assertEqual(read_bound("bound", q, self.lines[1:], self.infer(0))["evidence"], [0])

    def test_whole_response_veto_and_preserved_bindings(self):
        q = "When did Atlas launch in 2024?"
        self.assertIsNone(read_bound("bound", q, self.lines, self.infer(0, 1))["answer"])
        infer = self.infer(0, 1)
        result = read_bound("yearcheck", "Who owns Atlas and Birch?", self.lines, infer)
        self.assertEqual(len(result["bindings"]), 2)
        infer.assert_called_once()

    def test_entity_guard_ignores_answer_values_and_politeness(self):
        lines = [
            {"text": "Atlas has an owner.", "date": "", "speaker": ""},
            {"text": "Mira.", "date": "", "speaker": ""},
        ]
        result = read_bound("bound", "Please tell me who owns Atlas.", lines, self.infer(1))
        self.assertEqual(result["answer"], "Mira.")
        self.assertEqual(read_bound("bound", "Please tell me when Atlas launched.",
                                    self.lines, self.infer(1))["evidence"], [])

    def test_invalid_and_abstention_unchanged(self):
        infer = Mock(return_value={"count": 1, "slots": [{"status": "absent", "id": None}], "tokens": 4})
        self.assertEqual(read_bound("bound", "q", self.lines, infer),
                         {"answer": None, "evidence": [], "tokens": 4})
        infer.return_value = {"invalid": True, "tokens": 4}
        self.assertTrue(read_bound("bound", "q", self.lines, infer)["invalid"])
        with self.assertRaises(ValueError):
            read_bound("other", "q", self.lines, infer)


if __name__ == "__main__":
    unittest.main()
