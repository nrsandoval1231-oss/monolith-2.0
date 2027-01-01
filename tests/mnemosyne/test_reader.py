import unittest
from reader import answer, parse_note, parse_question, statistical_score, neural_score, features, Fact, Query


def note(ident, text, day="2025-01-01"):
    return {"id": ident, "text": text, "date": day, "speaker": "fixture"}


class ReaderTests(unittest.TestCase):
    def check(self, q, notes, value, evidence):
        for reader in ("symbolic", "statistical", "neural", "hybrid"):
            with self.subTest(reader=reader):
                self.assertEqual(answer(q, notes, {"reader": reader}),
                                 {"answer": value, "evidence": evidence})

    def test_elapsed(self):
        self.check("How many days between Orbit started and Orbit ended?", [
            note("a", "At 2024-02-28 UTC, Ada started Orbit."),
            note("b", "At 2024-03-01 UTC, Ada ended Orbit."),
        ], "2", ["a", "b"])

    def test_correction_and_conflict(self):
        a = note("a", "At 09:00 UTC, Ada assigned Orbit to Lee.")
        b = note("b", "Correction: At 09:00 UTC, Ada assigned Orbit to Jo.", "2025-01-02")
        q = "Who was assigned Orbit at 09:00 UTC?"
        self.check(q, [b, a], "Jo", ["b"])
        c = note("c", "At 09:00 UTC, Bea assigned Orbit to Kim.")
        self.check(q, [a, c], None, [])
        self.check("Who did Ada assign Orbit to at 09:00 UTC?", [a, c], "Lee", ["a"])

    def test_condition_and_hop(self):
        self.check("Who was assigned Orbit if the gate opens?", [
            note("a", "If the gate opens, Orbit is assigned to Lee."),
            note("b", "If the gate closes, Orbit is assigned to Jo."),
        ], "Lee", ["a"])
        self.check("Who manages the person assigned Orbit at 09:00 UTC?", [
            note("a", "At 09:00 UTC, Ada assigned Orbit to Lee."),
            note("b", "Lee reports to Jo."),
            note("c", "Kim reports to Pat."),
        ], "Jo", ["a", "b"])

    def test_abstention(self):
        self.check("Who manages the person assigned Orbit at 09:00 UTC?", [
            note("a", "At 09:00 UTC, Ada assigned Orbit to Lee."),
        ], None, [])
        self.check("How many days between Orbit started and Orbit ended?", [
            note("a", "At 2025-02-01 UTC, Ada started Orbit."),
            note("b", "At 2025-01-01 UTC, Ada ended Orbit."),
        ], None, [])

    def test_rankers_prefer_matching_facts(self):
        q = Query("assign", "Orbit", "09:00")
        good = features(q, Fact("assign", "Orbit", "Lee", "09:00"))
        bad = features(q, Fact("assign", "Other", "Lee", "10:00"))
        self.assertGreater(statistical_score(good), statistical_score(bad))
        self.assertGreater(neural_score(good), neural_score(bad))

    def test_paraphrases(self):
        self.check("Who received Orbit at 09:00 UTC?", [
            note("a", "At 09:00 UTC, Ada gave Orbit to Lee."),
        ], "Lee", ["a"])
        self.check("Who gets Orbit if the gate opens?", [
            note("a", "Provided the gate opens, Orbit is assigned to Lee."),
        ], "Lee", ["a"])
        self.check("Who is the manager of the person assigned Orbit at 09:00 UTC?", [
            note("a", "At 09:00 UTC, Ada gave Orbit to Lee."),
            note("b", "Lee works under Jo."),
        ], "Jo", ["a", "b"])
        self.check("How long in days did Orbit run?", [
            note("a", "At 2025-01-01 UTC, Ada began Orbit."),
            note("b", "At 2025-01-05 UTC, Ada ended Orbit."),
        ], "4", ["a", "b"])

    def test_position_prior_changes_bounded_retrieval(self):
        notes = [note("a", "At 09:00 UTC, Ada assigned Orbit to Lee.")]
        notes.extend(note(str(i), "At 10:00 UTC, Ada assigned Orbit to Jo.") for i in range(5))
        q = "Who was assigned Orbit at 09:00 UTC?"
        self.assertEqual(answer(q, notes, {"reader": "hybrid", "order_weight": 0})["answer"], "Lee")
        self.assertIsNone(answer(q, notes, {"reader": "hybrid", "order_weight": 12})["answer"])
        self.assertEqual(answer(q, notes, {"reader": "symbolic", "order_weight": 12})["answer"], "Lee")

    def test_invalid_configuration(self):
        with self.assertRaises(ValueError):
            answer("Who was assigned Orbit at 09:00 UTC?", [], {"reader": "unknown"})
        with self.assertRaises(ValueError):
            answer("Who was assigned Orbit at 09:00 UTC?", [], {"order_weight": 13})


if __name__ == "__main__":
    unittest.main()
