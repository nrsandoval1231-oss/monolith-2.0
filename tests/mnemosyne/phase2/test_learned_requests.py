"""Held-out invented questions for the synthetic request counter."""
import unittest

from learned_requests import predict_pair


class LearnedRequestTests(unittest.TestCase):
    def test_single_requests(self):
        for question in (
            "What is the address of the saffron archive?",
            "Who leads the research and development group at Noma?",
            "What is the difference between Kora and Vel?",
            "What is the location of the design and operations team?",
            "What is the launch date of Kora?",
        ):
            with self.subTest(question=question):
                self.assertFalse(predict_pair(question))

    def test_pairs(self):
        for question in (
            "Who owns the silver museum and when did it open?",
            "What are the owner and deadline of the slate project?",
            "When did the mint library open? Who owns it?",
            "Where is Kora based and what is its budget?",
            "Who owns Kora and who owns Vel?",
        ):
            with self.subTest(question=question):
                self.assertTrue(predict_pair(question))

    def test_repeatable(self):
        question = "What is the purpose of the lavender studio?"
        self.assertEqual([predict_pair(question) for _ in range(10)], [False] * 10)


if __name__ == "__main__":
    unittest.main()
