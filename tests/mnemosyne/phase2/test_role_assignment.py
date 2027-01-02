"""Synthetic unit tests for role assignment."""
import unittest

from role_assignment import affinity, requests, should_reverse


class RoleAssignmentTests(unittest.TestCase):
    def test_shared_attribute_tail(self):
        self.assertEqual(requests("What are the budget and location of Cedar?"),
                         ["What are the budget of Cedar?", "What are the location of Cedar?"])
        self.assertEqual(requests("What are the start date and end date of Cedar?"),
                         ["What are the start date of Cedar?", "What are the end date of Cedar?"])

    def test_scoped_and_commands(self):
        self.assertEqual(requests("For Cedar, tell me the owner; give me the deadline."),
                         ["For Cedar, tell me the owner", "For Cedar, give me the deadline."])
        self.assertEqual(requests("Regarding Cedar, list the budget and show me the location."),
                         ["Regarding Cedar, list the budget", "Regarding Cedar, show me the location."])

    def test_distinct_questions(self):
        self.assertEqual(requests("Who owns Cedar and when did Cedar launch?"),
                         ["Who owns Cedar?", "when did Cedar launch?"])
        self.assertEqual(requests("For Cedar, who owns it? Where is it located?"),
                         ["For Cedar, who owns it?", "For Cedar, Where is it located?"])

    def test_single_and_ambiguous(self):
        for q in ("Who owns Cedar and Birch together?", "What is the cost of Cedar?",
                  "Who owns Cedar and Birch and Maple?"):
            self.assertEqual(requests(q), [q])

    def test_role_and_inflection(self):
        self.assertGreater(affinity("Who founded Cedar?", "Ada is the founder of Cedar."),
                           affinity("Who founded Cedar?", "Cedar has 25 members."))
        self.assertGreater(affinity("How many members does Cedar have?", "Cedar has 25 members."),
                           affinity("How many members does Cedar have?", "Ada owns Cedar."))
        self.assertGreater(affinity("Where is Cedar located?", "Cedar is based in Oslo."),
                           affinity("Where is Cedar located?", "Cedar launched in 2022."))

    def test_contrastive_order(self):
        q = "Who owns Cedar and when did Cedar launch?"
        claims = ["Cedar launched in 2022.", "Mira owns Cedar."]
        self.assertTrue(should_reverse(q, claims))
        self.assertFalse(should_reverse(q, claims[::-1]))
        self.assertFalse(should_reverse(q, ["Cedar exists.", "Cedar exists."]))
        self.assertFalse(should_reverse("Who owns Cedar?", claims))

    def test_entity_order(self):
        self.assertTrue(should_reverse("Who owns Cedar and Birch?",
                                       ["Ada owns Birch.", "Mira owns Cedar."]))


if __name__ == "__main__":
    unittest.main()
