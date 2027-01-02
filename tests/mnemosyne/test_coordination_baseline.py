import unittest

from coordination_baseline import predicts_pair


class CoordinationBaselineTests(unittest.TestCase):
    def test_parallel_requests(self):
        for question in (
            "Where is the parcel and when was it delivered?",
            "Who signed it and who received it?",
            "What is the budget and is it approved?",
            "What is the start date and the end date?",
        ):
            with self.subTest(question=question):
                self.assertTrue(predicts_pair(question))

    def test_single_requests_and_empty_input(self):
        for question in (
            "",
            "Where is the red and blue box?",
            "Who bought bread and milk?",
            "What is the difference between copper and silver?",
            "When did Alice and Bob arrive?",
        ):
            with self.subTest(question=question):
                self.assertFalse(predicts_pair(question))


if __name__ == "__main__":
    unittest.main()
