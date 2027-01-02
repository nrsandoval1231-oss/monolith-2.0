"""Synthetic checks for CPU-only lexical binding."""
import unittest
from unittest.mock import patch

from cpu_binding import read_cpu, selector


def lines(*texts):
    return [{"text": text, "date": "", "speaker": ""} for text in texts]


class CpuBindingTests(unittest.TestCase):
    def test_independent_slots_and_shared_subject(self):
        q = "What are the owner and deadline for Cedar?"
        source = lines("Maple owner is Iris.", "Cedar deadline is Friday.",
                       "Cedar owner is Mira.")
        result = selector(q, source)
        self.assertEqual(result["count"], 2)
        self.assertEqual([s["id"] for s in result["slots"]], [2, 1])

    def test_missing_and_ambiguous(self):
        q = "What is the deadline for Cedar?"
        self.assertEqual(selector(q, lines("Maple deadline is Monday."))["slots"][0]["status"], "absent")
        self.assertEqual(selector(q, lines("Cedar deadline is Monday.", "Cedar deadline is Tuesday."))["slots"][0]["status"], "ambiguous")

    def test_same_line_allowed_by_selector(self):
        q = "What are the owner and deadline for Cedar?"
        result = selector(q, lines("Cedar owner is Mira and Cedar deadline is Friday."))
        self.assertEqual([s["id"] for s in result["slots"]], [0, 0])

    def test_modes_do_not_use_network(self):
        with patch("count_reader._post", side_effect=AssertionError("network")):
            for mode in ("linecpu", "repeatcpu", "factcpu"):
                with self.subTest(mode=mode):
                    result = read_cpu(mode, "What is the deadline for Cedar?",
                                      lines("Cedar deadline is Friday."))
                    self.assertEqual(result["evidence"], [0])
                    self.assertEqual(result["tokens"], 0)

    def test_fact_reader_binds_two_clauses_in_one_line(self):
        result = read_cpu("factcpu", "What are the owner and deadline for Cedar?",
                          lines("Cedar owner is Mira; Cedar deadline is Friday."))
        self.assertEqual(result["evidence"], [0])
        self.assertEqual(len(result["bindings"]), 2)

    def test_unknown_mode(self):
        with self.assertRaises(ValueError):
            read_cpu("unknown", "question", [])
