import sys
import types
import unittest
from unittest.mock import Mock, patch

from plan_reader import partition, read_plan


class PlanReaderTests(unittest.TestCase):
    def setUp(self):
        self.lines = [{"text": "Alpha fact"}, {"text": "Beta fact"}]
        self.question = "What changed? Where was it recorded?"

    def test_partition_scopes_and_discourse(self):
        self.assertEqual(partition("Regarding the release, what changed?\nAdditionally, where was it recorded?"),
                         ["Regarding the release, what changed?", "Regarding the release, where was it recorded?"])
        self.assertEqual(partition("Release notes:\n1. What changed?\n2. Who approved?"),
                         ["Release notes: What changed?", "Release notes: Who approved?"])

    def test_uncertain_syntax_stays_whole(self):
        for question in (self.question, "What changed and who approved?", 'What does "why?" mean?',
                         "What changed? What happened? Who approved?"):
            self.assertEqual(partition(question), [question])

    def test_planner_bindings_and_usage(self):
        planner = Mock(return_value=(["What changed?", "Who approved?"], 12, False))
        infer = Mock(return_value={"tokens": 7, "slots": [
            {"status": "supported", "id": 1}, {"status": "supported", "id": 0}]})
        with patch.dict(sys.modules, {"request_plan": types.SimpleNamespace(request_plan=planner)}):
            result = read_plan("planner", self.question, self.lines, infer)
        self.assertEqual(result, {"answer": "Beta fact; Alpha fact", "evidence": [0, 1], "tokens": 19,
                                  "bindings": [{"text": "Beta fact", "evidence": [1]},
                                               {"text": "Alpha fact", "evidence": [0]}]})
        infer.assert_called_once_with(["What changed?", "Who approved?"], self.lines)

    def test_cascade_uses_segment_before_planner(self):
        infer = Mock(return_value={"tokens": 3, "slots": [{"status": "absent", "id": None}]})
        with patch("plan_reader.segment", return_value=["What changed?", "Who approved?"]), \
             patch.dict(sys.modules, {"request_plan": types.SimpleNamespace(request_plan=Mock(side_effect=AssertionError))}):
            self.assertTrue(read_plan("cascade", self.question, self.lines, infer)["invalid"])
        infer.assert_called_once()

    def test_cascade_falls_back_and_rejects_partial(self):
        planner = Mock(return_value=(["A?", "B?"], 8, False))
        infer = Mock(return_value={"tokens": 4, "slots": [
            {"status": "supported", "id": 0}, {"status": "absent", "id": None}]})
        with patch("plan_reader.segment", return_value=[self.question]), \
             patch.dict(sys.modules, {"request_plan": types.SimpleNamespace(request_plan=planner)}):
            self.assertEqual(read_plan("cascade", self.question, self.lines, infer),
                             {"answer": None, "evidence": [], "tokens": 12})

    def test_invalid_planner_never_reads(self):
        infer = Mock()
        with patch.dict(sys.modules, {"request_plan": types.SimpleNamespace(request_plan=lambda q: ([], 9, True))}):
            self.assertEqual(read_plan("planner", self.question, self.lines, infer),
                             {"answer": None, "evidence": [], "tokens": 9, "invalid": True})
        infer.assert_not_called()

    def test_invalid_slot_and_source_rejected(self):
        for slots, lines in (([{"status": "supported", "id": True}], self.lines),
                             ([{"status": "supported", "id": 0}], [{"text": ""}])):
            result = read_plan("partition", "What changed?", lines,
                               lambda p, l: {"tokens": 4, "slots": slots})
            self.assertTrue(result["invalid"])
            self.assertIsNone(result["answer"])


if __name__ == "__main__":
    unittest.main()
