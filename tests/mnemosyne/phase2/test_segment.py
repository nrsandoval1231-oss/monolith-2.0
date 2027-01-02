import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent))
from segment import segment


class SegmentTests(unittest.TestCase):
    def test_independent_questions(self):
        self.assertEqual(segment("Who manages the garden? When does the gate close?"),
                         ["Who manages the garden?", "When does the gate close?"])
        self.assertEqual(segment("Is the room open? Does the lift work?"),
                         ["Is the room open?", "Does the lift work?"])

    def test_introductory_sentences(self):
        self.assertEqual(segment("I am planning a visit. This will help me prepare. "
                                 "Who manages the garden? When does the gate close?"),
                         ["Who manages the garden?", "When does the gate close?"])

    def test_enumerated_topic(self):
        self.assertEqual(segment("Garden access:\n1. Who manages it?\n2. When does the gate close?"),
                         ["Regarding Garden access, Who manages it?",
                          "Regarding Garden access, When does the gate close?"])
        self.assertEqual(segment("Garden access:\n- Who manages the garden?\n- When does the gate close?"),
                         ["Regarding Garden access, Who manages the garden?",
                          "Regarding Garden access, When does the gate close?"])
        self.assertEqual(segment("1) Who manages the garden?\n2) When does the gate close?"),
                         ["Who manages the garden?", "When does the gate close?"])

    def test_shared_scope_and_coordination(self):
        self.assertEqual(segment("Regarding the garden, who manages it? When does it close?"),
                         ["Regarding the garden, who manages it?",
                          "Regarding the garden, When does it close?"])
        self.assertEqual(segment("Who manages the garden and when does it close?"),
                         ["Who manages the garden?", "when does it close?"])

    def test_ambiguous_or_nested_stays_intact(self):
        for q in (
            "Who manages the garden and greenhouse?",
            "Who manages the garden? When does it close?",
            "What does \"why?\" mean? Where is the file?",
            "Who manages the garden (old site)? When does the gate close?",
            "Who manages the garden?Where is the gate?",
            "Who manages the garden?? Where is the gate?",
            "Who manages the garden? Where is the gate? Why is it shut?",
            "Who knows when the garden closes?",
            "What is the name of the person who manages the garden?",
            "Who manages the garden? Please explain.",
            "Who manages the garden? Where is the gate?!",
            "Garden access:\n- Who manages the garden?\n- When does it close?",
            "Dr. Example manages the garden. Who opens it?",
            "", "  Who manages the garden?  ",
        ):
            with self.subTest(q=q):
                self.assertEqual(segment(q), [q])


if __name__ == "__main__":
    unittest.main()
