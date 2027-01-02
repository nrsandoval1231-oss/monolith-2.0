"""Invented examples of two-claim ordering."""
import unittest

from claim_order import should_reverse


class ClaimOrderTests(unittest.TestCase):
    def test_property_pair(self):
        q = "What are the owner and deadline of Vela?"
        claims = ["The deadline for Vela is June 4.", "Mira owns Vela."]
        self.assertTrue(should_reverse(q, claims))
        self.assertFalse(should_reverse(q, claims[::-1]))

    def test_explicit_questions(self):
        q = "Who owns Vela and when did Vela launch?"
        self.assertTrue(should_reverse(q, ["Vela launched in 2024.", "Mira owns Vela."]))

    def test_explicit_commands(self):
        q = "Tell me the budget and give me the location of Vela."
        self.assertTrue(should_reverse(q, ["Vela is located in Oslo.", "Vela has a budget of $40."]))

    def test_ellipsis(self):
        q = "Who owns Vela and Neral?"
        self.assertTrue(should_reverse(q, ["Ada owns Neral.", "Mira owns Vela."]))

    def test_ambiguous_or_single_unchanged(self):
        self.assertFalse(should_reverse("What is the cost of Vela?", ["Mira owns Vela.", "Vela costs $40."]))
        self.assertFalse(should_reverse("Who owns Vela and Neral?", ["Vela and Neral share an owner.", "Vela and Neral share a director."]))
        self.assertFalse(should_reverse("Who owns Vela?", ["Mira owns Vela."]))
        self.assertFalse(should_reverse("Who owns Vela and Neral?", ["Mira owns Vela.", "Mira owns Vela."]))


if __name__ == "__main__":
    unittest.main()
