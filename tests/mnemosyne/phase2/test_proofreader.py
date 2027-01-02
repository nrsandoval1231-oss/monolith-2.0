import unittest
from unittest.mock import patch

from proofreader import proofreader


def lines(*texts):
    return [{"text": t, "date": "2026-03-04", "speaker": "user"} for t in texts]


def proposal(answer, evidence, **extra):
    return {"answer": answer, "evidence": evidence, "tokens": 19, **extra}


class ProofreaderTests(unittest.TestCase):
    @patch("proofreader.infer")
    def test_remaps_headers_and_preserves_usage(self, infer):
        infer.return_value = proposal("Mira", [0])
        out = proofreader("Who owns Cedar?", lines("Thanks.", "Cedar is owned by Mira."))
        self.assertEqual(out, proposal("Mira", [1]))

    @patch("proofreader.infer")
    def test_split_same_turn(self, infer):
        infer.return_value = proposal("Mira", [1])
        out = proofreader("Who owns Cedar?", lines("Cedar has a new owner.", "It is Mira."))
        self.assertEqual(out["evidence"], [0, 1])

    @patch("proofreader.infer")
    def test_unrelated_adjacent_other_speaker(self, infer):
        data = lines("Cedar is owned by Mira.", "It is Theo.")
        data[1]["speaker"] = "assistant"
        infer.return_value = proposal("Mira", [0])
        self.assertEqual(proofreader("Who owns Cedar?", data)["evidence"], [0])

    @patch("proofreader.infer")
    def test_correction_invalidates_stale_answer(self, infer):
        infer.return_value = proposal("Mira", [0])
        data = lines("Cedar owner is Mira.", "Correction: Cedar owner is Theo.")
        self.assertIsNone(proofreader("Who owns Cedar?", data)["answer"])

    @patch("proofreader.infer")
    def test_condition_is_preserved(self, infer):
        infer.return_value = proposal("Mira", [0])
        data = lines("Cedar owner is Mira.", "Cedar owner applies only after approval.")
        self.assertEqual(proofreader("Who owns Cedar?", data)["evidence"], [0, 1])

    @patch("proofreader.infer")
    def test_unrelated_revision_does_not_pollute(self, infer):
        infer.return_value = proposal("Mira", [0])
        data = lines("Cedar owner is Mira.", "Correction: Birch owner is Theo.")
        self.assertEqual(proofreader("Who owns Cedar?", data)["evidence"], [0])

    @patch("proofreader.infer")
    def test_cited_correction_also_invalidates(self, infer):
        infer.return_value = proposal("Mira", [0, 1])
        data = lines("Cedar owner is Mira.", "Correction: Cedar owner is Theo.")
        self.assertIsNone(proofreader("Who owns Cedar?", data)["answer"])

    @patch("proofreader.infer")
    def test_calculation_keeps_steps(self, infer):
        infer.return_value = proposal("12", [0, 1])
        data = lines("Cedar used 5 crates.", "Birch used 7 crates.")
        self.assertEqual(proofreader("How many crates in total?", data)["evidence"], [0, 1])

    @patch("proofreader.infer")
    def test_same_entity_different_property(self, infer):
        infer.return_value = proposal("Mira", [0])
        data = lines("Cedar owner is Mira.", "Correction: Cedar delivery changed.")
        self.assertEqual(proofreader("Who owns Cedar?", data)["evidence"], [0])

    @patch("proofreader.infer")
    def test_invalid_protocol_preserved(self, infer):
        infer.return_value = proposal(None, [], invalid=True)
        self.assertEqual(proofreader("Who?", lines("Cedar.")), infer.return_value)


if __name__ == "__main__":
    unittest.main()
