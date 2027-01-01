"""Regression checks for unresolved explicit contradictions."""
import unittest

from reason import symbolic


def ask(question, *texts):
    return symbolic(question, [{"text": t, "speaker": "user", "date": "2026-04-01"}
                               for t in texts])


class NegationTests(unittest.TestCase):
    def test_opposite_claims_abstain_in_either_order(self):
        for denial in ("Dana does not manage Luis.", "Dana doesn't manage Luis.",
                       "Dana doesn’t manage Luis.", "Dana never manages Luis.",
                       "Dana did not manage Luis.", "Dana didn't manage Luis."):
            for facts in (("Dana manages Luis.", denial), (denial, "Dana manages Luis.")):
                with self.subTest(facts=facts):
                    self.assertIsNone(ask("Who manages Luis?", *facts)["answer"])

    def test_unrelated_denials_do_not_suppress_answer(self):
        for denial in ("Dana doesn't manage Ada.", "Mara does not manage Luis.",
                       "Dana does not supervise Ada."):
            with self.subTest(denial=denial):
                got = ask("Who manages Luis?", "Dana manages Luis.", denial)
                self.assertEqual(got["answer"], "Dana")
                self.assertEqual(got["evidence"], [0])

    def test_disputed_candidate_cannot_be_replaced_by_another(self):
        self.assertIsNone(ask("Who manages Luis?", "Dana manages Luis.",
                              "Dana doesn't manage Luis.", "Mara manages Luis.")["answer"])

    def test_explicit_correction_resolves_prior_claim(self):
        got = ask("Who manages Luis?", "Dana manages Luis.",
                  "Correction: Dana does not manage Luis.", "Mara manages Luis.")
        self.assertEqual(got["answer"], "Mara")
        self.assertEqual(got["evidence"], [2])

    def test_roles_locations_and_permissions(self):
        cases = [
            ("Who is responsible for the visit?", "Dana is responsible for the visit.",
             "Dana isn't responsible for the visit."),
            ("Where is the workshop?", "The workshop is at Cedar Hall.",
             "The workshop isn't at Cedar Hall."),
            ("Can Luis deliver the supplies?", "Luis can deliver the supplies.",
             "Luis can't deliver the supplies."),
            ("Can Luis deliver the supplies?", "Luis is allowed to deliver the supplies.",
             "Luis isn't allowed to deliver the supplies."),
        ]
        for question, yes, no in cases:
            with self.subTest(question=question):
                self.assertIsNone(ask(question, yes, no)["answer"])

    def test_disputed_prerequisite_does_not_grant_permission(self):
        got = ask("Can Luis deliver the supplies?",
                  "If Mara approves the shipment, Luis may deliver the supplies.",
                  "Mara approved the shipment.", "Mara didn't approve the shipment.")
        self.assertIsNone(got["answer"])


if __name__ == "__main__":
    unittest.main()
