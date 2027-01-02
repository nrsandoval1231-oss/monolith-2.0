import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent))
from slot_split import slots


class SlotSplitTests(unittest.TestCase):
    def test_independent_sentences(self):
        self.assertEqual(slots("Who owns Atlas? Where is Atlas stored?"),
                         ["Who owns Atlas?", "Where is Atlas stored?"])
        self.assertEqual(slots("Please answer these questions. When is pickup? Where is dropoff?"),
                         ["When is pickup?", "Where is dropoff?"])

    def test_shared_scope_and_coordinated_fallback(self):
        self.assertEqual(slots("Regarding my car, who fixed it? When was it sold?"),
                         ["Regarding my car, who fixed it?", "Regarding my car, When was it sold?"])
        self.assertEqual(slots("About the north site. Who approves it? When does work start?"),
                         ["About the north site, Who approves it?", "About the north site, When does work start?"])
        self.assertEqual(slots("Regarding my car, who fixed it and when was it sold?"),
                         ["Regarding my car, who fixed it?", "Regarding my car, when was it sold?"])

    def test_preserves_ambiguous_input(self):
        for question in (
            "Who owns Atlas and Beacon?", "Who owns Atlas? Where is it?",
            "Who owns Atlas? Think carefully.", "Who owns Atlas? Where is Beacon? When does it open?",
            'What does "why?" mean? Where is the file?',
            "Who owns Atlas (the old one)? Where is Beacon?",
            "Who owns Atlas?? Where is Beacon?", "Who owns Atlas?Where is Beacon?",
            "Who owns Atlas... Where is Beacon?", "Who owns Atlas? Where is Beacon?!",
            "Who knows who owns Atlas and where it is?",
            "What is the value of x? Is that correct?", "", "  Who owns Atlas?  ",
        ):
            with self.subTest(question=question):
                self.assertEqual(slots(question), [question])


if __name__ == "__main__":
    unittest.main()
