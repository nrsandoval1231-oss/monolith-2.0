import unittest
from contextual import interpret


def lines(*items):
    return [f"2025-02-10 {'user' if i % 2 == 0 else 'assistant'}: {item}"
            for i, item in enumerate(items)]


class ContextualTests(unittest.TestCase):
    def test_reported_permission_with_confirmed_signoff(self):
        q = "Am I allowed to release the draft?"
        evidence = lines("Leah said I may release the draft only after Ellis signs off.",
                         "Ellis has signed off this morning.")
        result = interpret(q, evidence)
        self.assertEqual(result["answer"], "Yes, under the stated condition, Ellis has signed off.")
        self.assertEqual(result["evidence"], [0, 1])
        self.assertEqual(result["rule"], "reported_permission_confirmed")

    def test_discourse_framing_preserves_conditions(self):
        evidence = lines("The chair said I may issue the pass only after Jules signs off. Jules signed off.")
        self.assertEqual(interpret("Thinking about my plan, may I issue the pass?", evidence)["answer"][:3], "Yes")
        self.assertIsNone(interpret("Please check before Jules signs off, may I issue the pass?", evidence))
        self.assertIsNone(interpret("If there is an exception, may I issue the pass?", evidence))

    def test_missing_is_not_negative_and_permission_is_not_action(self):
        q = "Can I release the draft?"
        report = "Leah said I may release the draft only after Ellis signs off."
        self.assertIsNone(interpret(q, lines(report)))
        self.assertIsNone(interpret(q, lines(report, "Ellis will sign off tomorrow.")))
        self.assertIsNone(interpret("Did I release the draft?", lines(report, "Ellis signed off.")))
        pending = interpret(q, lines(report, "Ellis has not signed off yet."))
        self.assertEqual(pending["rule"], "reported_permission_pending")
        self.assertIn("not yet confirmed", pending["answer"])

    def test_conflicts_and_extra_restrictions(self):
        q = "Can I release the draft?"
        report = "Leah said I may release the draft only after Ellis signs off."
        self.assertIsNone(interpret(q, lines(report, "Ellis signed off.", "Ellis has not signed off.")))
        self.assertIsNone(interpret(q, lines(report, "Ellis signed off. You also need further approval.")))
        self.assertIsNone(interpret(q, lines("Leah said I may release the draft only after Ellis signs off and Quinn approves.",
                                             "Ellis signed off.")))
        self.assertIsNone(interpret(q, lines(report, "Quinn signed off.")))

    def test_signoff_must_match_the_grant_scope(self):
        q = "Can I release the draft?"
        report = "Leah said I may release the draft only after Ellis signs off."
        for fact in ("Ellis signed off on the unrelated budget.",
                     "Ellis signed off on the budget for the draft.",
                     "Has Ellis signed off?",
                     "I wonder whether Ellis signed off.",
                     "Ellis will have signed off by tomorrow."):
            self.assertIsNone(interpret(q, lines(report, fact)), fact)
        self.assertEqual(interpret(q, lines(report, "Ellis signed off on the draft this morning."))["rule"],
                         "reported_permission_confirmed")
        scoped = "Leah said I may release the draft only after Ellis signs off on the review."
        self.assertEqual(interpret(q, lines(scoped, "Ellis signed off on the review."))["rule"],
                         "reported_permission_confirmed")
        self.assertIsNone(interpret(q, lines(scoped, "Ellis signed off on the budget.")))

    def test_revoked_or_denied_permission_blocks_grant(self):
        q = "Can I release the draft?"
        report = "Leah said I may release the draft only after Ellis signs off."
        for denial in ("I am not permitted to release the draft.", "I am forbidden to release the draft.",
                       "Ellis did not sign off on the draft.", "Ellis never signed off.",
                       "My permission to release the draft was revoked.",
                       "I cannot release the draft.",
                       "I can't release the draft.",
                       "I may not release the draft."):
            self.assertIsNone(interpret(q, lines(report, "Ellis signed off.", denial)), denial)

    def test_split_sentences_keep_original_indices(self):
        result = interpret("Can I release the draft?",
                           lines("The draft is ready. Leah said I may release the draft only after Ellis signs off. Ellis signed off."))
        self.assertEqual(result["evidence"], [0])
        self.assertEqual(result["rule"], "reported_permission_confirmed")

    def test_natural_permission_framing(self):
        evidence = lines("The coordinator said I may dispatch the packet only after Avery signs off.",
                         "Avery signed off.")
        for question in ("Do I have permission to dispatch the packet?",
                         "Does that mean I can dispatch the packet?",
                         "Did the coordinator allow me to dispatch the packet?"):
            self.assertEqual(interpret(question, evidence)["rule"], "reported_permission_confirmed")

    def test_named_booking_change(self):
        q = "Which venue is currently booked for the autumn symposium?"
        facts = lines("The autumn symposium was booked at Amber Room on 2025-04-08.",
                      "The Amber Room booking was cancelled.",
                      "The autumn symposium was rebooked at Birch Room on 2025-04-11.")
        result = interpret(q, facts)
        self.assertEqual(result, {"answer": "Birch Room", "evidence": [0, 1, 2],
                                  "rule": "contextual_cancelled_replacement"})
        self.assertIsNone(interpret(q, facts[:2]))
        self.assertIsNone(interpret(q, facts[1:]))
        self.assertIsNone(interpret(q, facts[:2] + lines("The autumn symposium will be rebooked at Birch Room on 2025-04-11.")))
        self.assertIsNone(interpret(q, facts + lines("The autumn symposium was rebooked at Cedar Room on 2025-04-12.")))

    def test_unrelated_cancellation_and_fallback(self):
        q = "Where is the autumn symposium booked now?"
        self.assertIsNone(interpret(q, lines("The autumn symposium was booked at Amber Room on 2025-04-08.",
                                             "The winter symposium booking was cancelled.",
                                             "The autumn symposium was rebooked at Birch Room on 2025-04-11.")))
        result = interpret("How many days from the launch to the return?",
                           lines("The launch was on 2025-03-01.", "The return was on 2025-03-05."))
        self.assertEqual(result["answer"], "4")
        self.assertEqual(result["rule"], "elapsed_calendar_days")


if __name__ == "__main__":
    unittest.main()
