"""Synthetic syntax tests for coordinated fact detection."""
import unittest

from coordination import predicts_pair


class CoordinationTests(unittest.TestCase):
    def test_distinct_heads_with_shared_scope(self):
        for q in ("What are the owner and deadline for the project?",
                  "Tell me the cost and location of the event.",
                  "What is the status and priority of the request?",
                  "List the name and address of the office."):
            with self.subTest(q=q):
                self.assertTrue(predicts_pair(q))

    def test_single_target_or_compound(self):
        for q in ("Who owns the project?", "What is the research and development budget?",
                  "What is the cost of design and construction?",
                  "What is the current status and state of the project?",
                  "What is the name of Smith and Wesson?",
                  "What is the location with a desk and a chair?",
                  "What are Smith and Jones responsible for?",
                  "What are the owner and deadline? When is it due?",
                  "What is the budget for research and development?",
                  "What are the owner, deadline and cost?"):
            with self.subTest(q=q):
                self.assertFalse(predicts_pair(q))

    def test_unknown_input(self):
        for q in ("", "and", None):
            self.assertFalse(predicts_pair(q))


if __name__ == "__main__":
    unittest.main()
