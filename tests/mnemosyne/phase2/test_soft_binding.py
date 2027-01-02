"""Synthetic tests for fuzzy lexical binding."""
import unittest
from unittest.mock import patch

from soft_binding import read_soft, soft_selector


def lines(*texts):
    return [{"text": text, "date": "", "speaker": ""} for text in texts]


class SoftBindingTests(unittest.TestCase):
    def test_independent_slots_with_scope(self):
        result = soft_selector("What are the owner and deadline for Cedar?", lines(
            "Maple deadline is Tuesday.", "Cedar owner is Mira.", "Cedar deadline is Friday."))
        self.assertEqual([slot["id"] for slot in result["slots"]], [1, 2])

    def test_inflections_and_missing_scope(self):
        result = soft_selector("Who manages Cedar?", lines("Mira manages Maple.", "Mira is managing Cedar."))
        self.assertEqual(result["slots"][0]["id"], 1)
        self.assertEqual(soft_selector("Who manages Cedar?", lines("Mira manages Maple."))["slots"][0]["status"], "absent")

    def test_ties_abstain(self):
        result = soft_selector("What is the deadline for Cedar?", lines(
            "Cedar deadline is Friday.", "Cedar deadline is Monday."))
        self.assertEqual(result["slots"][0]["status"], "ambiguous")

    def test_fact_mode_splits_shared_line(self):
        result = read_soft("softfact", "What are the owner and deadline for Cedar?",
                           lines("Cedar owner is Mira; Cedar deadline is Friday."))
        self.assertEqual(result["evidence"], [0])
        self.assertEqual(len(result["bindings"]), 2)

    def test_line_modes_are_offline(self):
        with patch("count_reader._post", side_effect=AssertionError("network")):
            for mode in ("softline", "softrepeat", "softfact"):
                with self.subTest(mode=mode):
                    result = read_soft(mode, "What is the deadline for Cedar?", lines("Cedar deadline is Friday."))
                    self.assertEqual(result["evidence"], [0])
                    self.assertEqual(result["tokens"], 0)

    def test_unknown_mode(self):
        with self.assertRaises(ValueError):
            read_soft("unknown", "question", [])
