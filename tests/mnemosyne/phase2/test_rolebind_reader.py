"""Offline adversarial tests of role-aware source checks."""
import unittest
from unittest.mock import Mock

from rolebind_reader import _role_conflict, _year_conflict, read_rolebind


class RolebindTests(unittest.TestCase):
    def test_event_year_versus_reporting_year(self):
        q = "What launched in 2024?"
        self.assertTrue(_year_conflict(q, "The vehicle launched in 2023."))
        self.assertFalse(_year_conflict(q, "The report published in 2023 describes the launch."))
        self.assertFalse(_year_conflict(q, "The 2023 report describes a launch."))
        self.assertFalse(_year_conflict("What launched in 2023 or 2024?", "It launched in 2022."))
        self.assertFalse(_year_conflict(q, "It launched in 2024."))
        self.assertTrue(_year_conflict("What was the Atlas launch in 2024?",
                                       "Atlas launched in 2023."))
        self.assertFalse(_year_conflict("What was the Atlas launch in 2024?",
                                        "Atlas report published in 2023."))

    def test_named_subject_vs_answer_value(self):
        lines = [{"text": "Atlas launched rockets."}, {"text": "Birch launched rockets."},
                 {"text": "Mira."}]
        self.assertTrue(_role_conflict("Please tell me when Atlas launched rockets.", lines[1]["text"], lines))
        self.assertFalse(_role_conflict("Who owns Atlas?", lines[2]["text"], lines))
        self.assertFalse(_role_conflict("When did Atlas launch rockets?", lines[0]["text"], lines))
        self.assertFalse(_role_conflict("When did Atlas and Birch launch?", lines[1]["text"], lines))
        self.assertTrue(_role_conflict("when did atlas launch rockets?", "birch launched rockets.",
                                       [{"text": "atlas launched rockets."}, {"text": "birch launched rockets."}]))
        self.assertTrue(_role_conflict("For Atlas launched rockets?", "Birch launched rockets.", lines))

    def test_joint_once_and_preserve_outcomes(self):
        lines = [{"text": "Atlas launched rockets."}, {"text": "Birch launched rockets."}]
        infer = Mock(return_value={"count": 1, "slots": [{"status": "supported", "id": 1}], "tokens": 13})
        self.assertEqual(read_rolebind("When did Atlas launch rockets?", lines, infer),
                         {"answer": None, "evidence": [], "tokens": 13})
        infer.assert_called_once()
        infer.return_value = {"count": 1, "slots": [{"status": "absent", "id": None}], "tokens": 7}
        self.assertEqual(read_rolebind("q", lines, infer), {"answer": None, "evidence": [], "tokens": 7})
        infer.return_value = {"invalid": True, "tokens": 3}
        self.assertTrue(read_rolebind("q", lines, infer)["invalid"])


if __name__ == "__main__":
    unittest.main()
