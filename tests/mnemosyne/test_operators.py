import unittest
from operators import interpret


def lines(*texts):
    return [f"2024-03-01 {'user' if i % 2 == 0 else 'assistant'}: {text}"
            for i, text in enumerate(texts)]


class OperatorTests(unittest.TestCase):
    def test_elapsed_uses_event_dates_not_line_dates(self):
        result = interpret("How many days passed between the kiln opening and the kiln closing?",
                           lines("The kiln opening was on February 27, 2024.",
                                 "The kiln closing was on March 2, 2024."))
        self.assertEqual(result, {"answer": "4", "evidence": [0, 1], "rule": "elapsed_calendar_days"})

    def test_elapsed_iso_and_reversed(self):
        evidence = lines("The ferry launch was on 2024-04-03.",
                         "The ferry return was on 2024-04-08.")
        self.assertEqual(interpret("How many days from the ferry launch to the ferry return?", evidence)["answer"], "5")
        self.assertIsNone(interpret("How many days from the ferry return to the ferry launch?", evidence))

    def test_two_inspections(self):
        facts = lines("The first inspection took place on 2024-06-10.",
                      "The second inspection took place on 2024-06-17.")
        self.assertEqual(interpret("How many days elapsed between the two inspections?", facts)["answer"], "7")

    def test_elapsed_missing_uncertain_or_conflicting(self):
        question = "How many days between the vault opening and the vault closing?"
        self.assertIsNone(interpret(question, lines("The vault opening was on 2024-01-01.", "The vault closing is planned.")))
        self.assertIsNone(interpret(question, lines("The vault opening was on 2024-01-01.",
                                                   "Perhaps the vault closing was on 2024-01-05.")))
        self.assertIsNone(interpret(question, lines("The vault opening was on 2024-01-01.",
                                                   "The vault closing was on 2024-01-05.",
                                                   "The vault closing was on 2024-01-06.")))
        self.assertIsNone(interpret(question, lines("The vault opening was recorded at 2024-01-01T10:00Z.",
                                                   "The vault closing was on 2024-01-05.")))

    def test_permission_requires_sufficient_rule_and_fact(self):
        q = "Was the crew allowed to enter the laboratory?"
        facts = lines("If the inspector signs the form, the crew may enter the laboratory.",
                      "The inspector signed the form.")
        self.assertEqual(interpret(q, facts), {"answer": "Yes", "evidence": [0, 1],
                                             "rule": "permission_after_sufficient_condition"})
        self.assertIsNone(interpret(q, facts[:1]))
        self.assertIsNone(interpret(q, lines("The crew may enter the laboratory only if the inspector signs the form.",
                                             "The inspector signed the form.")))
        self.assertIsNone(interpret(q, lines("If the inspector signs the form, the crew may enter the laboratory.",
                                             "The inspector did not sign the form.")))

    def test_permission_does_not_establish_occurrence(self):
        q = "Did the crew enter the laboratory?"
        self.assertIsNone(interpret(q, lines("If the inspector signs the form, the crew may enter the laboratory.",
                                             "The inspector signed the form.")))
        result = interpret(q, lines("The crew did not enter the laboratory."))
        self.assertEqual(result["answer"], "No")
        self.assertEqual(result["evidence"], [0])
        self.assertIsNone(interpret(q, lines("Maybe the crew did not enter the laboratory.")))
        self.assertIsNone(interpret(q, lines("The crew did not enter the laboratory.",
                                             "The crew entered the laboratory.")))
        self.assertEqual(interpret("Is the workshop booked?", lines("The workshop is not booked yet."))["answer"], "No")

    def test_explicit_grant_after_signoff(self):
        q = "Was the crew allowed to enter the laboratory?"
        facts = lines("The crew is allowed to enter the laboratory only after Morgan signs off.",
                      "Morgan has signed off this morning.")
        self.assertEqual(interpret(q, facts)["answer"], "Yes")
        self.assertIsNone(interpret(q, lines("The crew may enter the laboratory only after Morgan signs off.",
                                             "Morgan has signed off this morning.")))
        self.assertIsNone(interpret(q, lines("The crew is forbidden to enter the laboratory after Morgan signs off.",
                                             "Morgan has signed off this morning.")))
        self.assertIsNone(interpret(q, lines("If Morgan signs off, the crew may enter the laboratory.",
                                             "Morgan will sign off tomorrow.")))
        self.assertIsNone(interpret(q, lines("If Morgan signs off, the crew may enter the laboratory.",
                                             "Morgan signed off.",
                                             "The crew is not allowed to enter the laboratory.")))

    def test_booking_replacement_requires_explicit_cancellation(self):
        q = "Which venue is currently booked for the spring workshop?"
        facts = lines("The spring workshop booking was cancelled.",
                      "The spring workshop was rebooked at Cedar Hall.")
        self.assertEqual(interpret(q, facts), {"answer": "Cedar Hall", "evidence": [0, 1],
                                             "rule": "cancelled_and_replaced_booking"})
        self.assertIsNone(interpret(q, facts[:1]))
        self.assertIsNone(interpret(q, facts[1:]))
        self.assertIsNone(interpret(q, facts + lines("The spring workshop was rebooked at Birch Hall.")))
        self.assertIsNone(interpret(q, lines("The autumn workshop booking was cancelled.",
                                             "The spring workshop was rebooked at Cedar Hall.")))
        self.assertIsNone(interpret(q, lines("The spring workshop was rebooked at Cedar Hall.",
                                             "The spring workshop booking was cancelled.")))

    def test_unrelated_questions_and_invalid_lines(self):
        self.assertIsNone(interpret("What is the capital of a country?", ["2024-03-01 user: The meeting was cancelled."]))
        self.assertIsNone(interpret("Did the crew enter?", ["2024-03-01 tool: The crew did not enter."]))


if __name__ == "__main__":
    unittest.main()
