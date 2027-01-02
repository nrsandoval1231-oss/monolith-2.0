"""Synthetic checks for predicate, argument, and citation binding."""
import unittest

from relation_reader import read_relation


def line(text):
    return {"text": text, "date": "", "speaker": ""}


def read(question, lines, parts=None, mode="relation"):
    return read_relation(mode, question, [line(t) for t in lines],
                         lambda q: parts if parts is not None else [q])


class RelationTests(unittest.TestCase):
    def test_shared_source_and_inflections(self):
        result = read("Who owns the lamp and who manages the desk?",
                      ["Mira owned the lamp; Leo manages the desk."],
                      ["Who owns the lamp?", "Who manages the desk?"])
        self.assertEqual(result["evidence"], [0])
        self.assertEqual(result["bindings"][0]["text"], "Mira owned the lamp")
        self.assertEqual(result["countTrace"]["count"], 2)
        self.assertEqual(result["tokens"], 0)

    def test_subject_predicate_and_argument_are_required(self):
        for source in ["Mira manages the lamp.", "Mira owns the desk.",
                       "The lamp owns Mira.", "Mira does not own the lamp."]:
            with self.subTest(source=source):
                self.assertIsNone(read("Who owns the lamp?", [source])["answer"])
        self.assertIsNone(read("What does Mira own?", ["Leo owns the lamp."])["answer"])
        self.assertEqual(read("What does Mira own?", ["Mira owns the lamp."])["answer"],
                         "Mira owns the lamp.")

    def test_temporal_and_location_roles(self):
        self.assertEqual(read("When does the festival start?", ["The festival starts on Friday."])["evidence"], [0])
        self.assertIsNone(read("When does the festival start?", ["The festival starts in the hall."])["answer"])
        self.assertEqual(read("Where does the festival start?", ["The festival starts in the hall."])["evidence"], [0])
        self.assertIsNone(read("Where does the festival start?", ["The festival starts on Friday."])["answer"])

    def test_ambiguity_and_duplicate_claims(self):
        self.assertIsNone(read("Who owns the lamp?", ["Mira owns the lamp.", "Leo owns the lamp."])["answer"])
        self.assertIsNone(read("Who owns the lamp?", ["Mira owns the lamp.", "Mira does not own the lamp."])["answer"])
        self.assertEqual(read("Who owns the lamp?", ["Mira owns the lamp.", "Mira owns the lamp."])["evidence"], [0])
        result = read("Who owns the lamp and who owns the lamp?", ["Mira owns the lamp."],
                      ["Who owns the lamp?", "Who owns the lamp?"])
        self.assertIsNone(result["answer"])

    def test_fixed_count_disagreement(self):
        result = read("Who owns the lamp?", ["Mira owns the lamp."],
                      ["Who owns the lamp?", "Who manages the desk?"], "relfixed")
        self.assertEqual(result["countTrace"]["count"], 1)
        self.assertEqual(result["evidence"], [0])
        result = read("What are the owner and deadline?", ["Mira owns the lamp."],
                      ["What are the owner and deadline?"], "relfixed")
        self.assertEqual(result["countTrace"]["count"], 2)
        self.assertIsNone(result["answer"])


if __name__ == "__main__":
    unittest.main()
