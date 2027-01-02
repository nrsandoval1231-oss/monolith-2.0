"""Independent synthetic examples of requested role spans."""
import unittest

from role_spans import roles


class RoleSpanTests(unittest.TestCase):
    def test_permissions_and_amounts(self):
        self.assertEqual(roles("What are the read-only permissions and the payable amounts for Cedar?"),
                         ["read-only permissions", "payable amounts"])
        self.assertEqual(roles("List the permitted actions and describe the payment limits for Cedar."),
                         ["permitted actions", "payment limits"])

    def test_counts_and_ordinals(self):
        self.assertEqual(roles("What are the inbound counts and outbound totals for Cedar?"),
                         ["inbound counts", "outbound totals"])
        self.assertEqual(roles("List the first and second readings for Cedar."),
                         ["first readings", "second readings"])

    def test_shared_context(self):
        self.assertEqual(roles("In May 2024, what are the input voltage and output current, for Cedar?"),
                         ["input voltage", "output current"])
        self.assertEqual(roles("For Cedar, list the permissions; identify the amounts."),
                         ["permissions", "amounts"])

    def test_questions_and_actions(self):
        self.assertEqual(roles("Who approved Cedar and when did it launch?"),
                         ["Who approved", "when launch"])
        self.assertEqual(roles("What is the amount and what is the count?"), ["amount", "count"])

    def test_plural_heads(self):
        self.assertEqual(roles("What are the permissions and amounts for Cedar?"),
                         ["permissions", "amounts"])
        self.assertEqual(roles("What are the terms and conditions of the agreement?"),
                         ["terms and conditions"])

    def test_typography(self):
        self.assertEqual(roles("Report (1) the permissions (2) the amounts"),
                         ["permissions", "amounts"])
        self.assertEqual(roles("What are the permissions, the amounts, and the counts?"),
                         ["permissions", "amounts", "counts"])

    def test_compounds_and_empty(self):
        self.assertEqual(roles(""), [])
        self.assertEqual(roles("What is the research and development budget?"),
                         ["research and development budget"])
        self.assertEqual(roles("What is the color of the roof and the door?"), ["color"])
        self.assertEqual(roles("What is the read-only permission for Cedar?"), ["read-only permission"])


if __name__ == "__main__":
    unittest.main()
