"""Offline checks for claim-level selection and original citation mapping."""
import json
import unittest
from unittest.mock import Mock

from fact_reader import _atomic_lines, read_fact, read_fact_syntax


def count_response(count):
    return {"usage": {"total_tokens": 7}, "choices": [{"finish_reason": "stop",
            "message": {"content": json.dumps({"count": count})}}]}


def line(text):
    return {"text": text, "date": "", "speaker": ""}


def selection(a, b):
    return {"count": 2, "tokens": 11, "slots": [
        {"status": "supported", "id": a}, {"status": "supported", "id": b}]}


class FactReaderTests(unittest.TestCase):
    def test_shared_passage_maps_distinct_claims_to_one_citation(self):
        lines = [line("Mira owns the release; Leo manages the review.")]
        infer = Mock(return_value=selection(0, 1))
        result = read_fact("Who owns the release and who manages the review?", lines,
                           infer, lambda _: count_response(2))
        self.assertEqual(result["evidence"], [0])
        self.assertEqual(result["bindings"], [
            {"text": "Mira owns the release", "evidence": [0]},
            {"text": "Leo manages the review.", "evidence": [0]}])
        self.assertEqual(result["tokens"], 18)
        self.assertEqual(result["countTrace"]["count"], 2)
        self.assertEqual(len(infer.call_args.args[1]), 2)

    def test_duplicate_claim_and_missing_slot_abstain(self):
        lines = [line("Mira owns the release."), line("Mira owns the release.")]
        infer = Mock(return_value=selection(0, 1))
        result = read_fact("What are the owner and deadline?", lines, infer,
                           lambda _: count_response(2))
        self.assertIsNone(result["answer"])
        infer.assert_not_called()
        lines.append(line("The deadline is Friday."))
        infer.return_value = {"count": 2, "tokens": 11, "slots": [
            {"status": "supported", "id": 0}, {"status": "absent", "id": None}]}
        result = read_fact("What are the owner and deadline?", lines, infer,
                           lambda _: count_response(2))
        self.assertIsNone(result["answer"])
        self.assertEqual(result["tokens"], 18)

    def test_independent_conjunction_and_compound_name(self):
        atoms, origins = _atomic_lines([line("Mira owns the release and Leo manages the review."),
                                        line("Research and development is funded.")])
        self.assertEqual(origins, [0, 0, 1])
        self.assertEqual(atoms[2]["text"], "Research and development is funded.")

    def test_single_uses_frozen_reader(self):
        infer = Mock(return_value={"count": 1, "tokens": 3,
                                   "slots": [{"status": "absent", "id": None}]})
        result = read_fact("Who owns it?", [line("Mira owns it.")], infer,
                           lambda _: count_response(1))
        self.assertIsNone(result["answer"])
        self.assertEqual(result["tokens"], 10)
        infer.assert_called_once()

    def test_invalid_selection_preserves_usage(self):
        infer = Mock(return_value=selection(0, 99))
        result = read_fact("What are the owner and deadline?",
                           [line("Mira owns it."), line("It is due Friday.")], infer,
                           lambda _: count_response(2))
        self.assertTrue(result["invalid"])
        self.assertEqual(result["tokens"], 18)

    def test_syntax_count_uses_injected_selector(self):
        infer = Mock(return_value=selection(0, 1))
        result = read_fact_syntax("What are the owner and deadline?",
                                  [line("Mira owns it; the deadline is Friday.")], infer)
        self.assertEqual(result["countTrace"], {"count": 2, "tokens": 0, "invalid": False})
        self.assertEqual(result["evidence"], [0])
        self.assertEqual(result["tokens"], 11)


if __name__ == "__main__":
    unittest.main()
