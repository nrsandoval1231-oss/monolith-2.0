"""Offline tests for gated routing and protocol retry accounting."""
import unittest
from unittest.mock import patch

from gated_reader import gated_route, read_gated


class GatedReaderTests(unittest.TestCase):
    def test_gate_requires_two_nonempty_parts(self):
        with patch("gated_reader.segment") as segment:
            for parts in ([], ["one"], ["one", ""], ["one", None], "ab", ["a", "b", "c"]):
                segment.return_value = parts
                self.assertEqual(gated_route("request"), "joint")
            segment.return_value = ["first?", "second?"]
            self.assertEqual(gated_route("request"), "segment")

    @patch("gated_reader.joint_plan")
    @patch("gated_reader.read_parts")
    @patch("gated_reader.segment")
    def test_routes_and_valid_abstention_never_retries(self, segment, read, joint):
        empty = {"answer": None, "evidence": [], "tokens": 8}
        segment.return_value = ["first?", "second?"]
        read.return_value = empty
        self.assertEqual(read_gated("repair", "q", []), {**empty, "retries": 0})
        read.assert_called_once_with("segment", "q", [])
        joint.assert_not_called()
        read.reset_mock()
        segment.return_value = ["q"]
        joint.return_value = empty
        self.assertEqual(read_gated("repair", "q", []), {**empty, "retries": 0})
        joint.assert_called_once_with("q", [])
        read.assert_not_called()

    @patch("gated_reader.joint_plan")
    @patch("gated_reader.read_parts")
    @patch("gated_reader.segment")
    def test_retry_counts_failed_attempt_and_preserves_fallback(self, segment, read, joint):
        segment.return_value = ["q"]
        bad = {"answer": None, "evidence": [], "tokens": 11, "invalid": True}
        joint.return_value = bad
        for fallback in ({"answer": "source", "evidence": [0], "tokens": 7}, bad):
            read.return_value = fallback
            result = read_gated("repair", "q", [])
            self.assertEqual(result, {**fallback, "tokens": 11 + fallback["tokens"], "retries": 1})
            read.assert_called_with("blend", "q", [])

    @patch("gated_reader.read_parts")
    @patch("gated_reader.segment")
    def test_gated_does_not_retry_invalid_segment(self, segment, read):
        segment.return_value = ["a?", "b?"]
        bad = {"answer": None, "evidence": [], "tokens": 4, "invalid": True}
        read.return_value = bad
        self.assertEqual(read_gated("gated", "q", []), {**bad, "retries": 0})
        read.assert_called_once_with("segment", "q", [])

    @patch("gated_reader.segment")
    def test_unknown_mode_rejected(self, segment):
        with self.assertRaises(ValueError):
            read_gated("other", "q", [])
        segment.assert_not_called()


if __name__ == "__main__":
    unittest.main()
