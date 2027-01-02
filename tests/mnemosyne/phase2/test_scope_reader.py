"""Offline tests of scoped joint reader variants."""
import json
import copy
import unittest
from unittest.mock import Mock, patch

from joint_plan import joint_schema
from scope_reader import infer_scope, read_scope, scope_annotations


class ScopeReaderTests(unittest.TestCase):
    def setUp(self):
        self.lines = [{"text": "Mira owns it.", "date": "2026-01-01", "speaker": "Owner"}]

    def test_modes_share_validated_rendering(self):
        infer = Mock(return_value={"count": 1, "slots": [{"status": "supported", "id": 0}], "tokens": 9})
        for mode in ("contrast", "scope"):
            result = read_scope(mode, "Who owns it?", self.lines, infer)
            self.assertEqual(result, {"answer": "Mira owns it.", "evidence": [0], "tokens": 9})
            infer.assert_called_with(mode, "Who owns it?", self.lines)
        with self.assertRaises(ValueError):
            read_scope("other", "q", self.lines, infer)

    def test_missing_invalid_and_unavailable(self):
        infer = Mock(return_value={"count": 2, "slots": [
            {"status": "supported", "id": 0}, {"status": "absent", "id": None}], "tokens": 8})
        self.assertEqual(read_scope("scope", "q", self.lines, infer),
                         {"answer": None, "evidence": [], "tokens": 8})
        infer.return_value = {"count": 1, "slots": [{"status": "supported", "id": 9}], "tokens": 8}
        self.assertTrue(read_scope("contrast", "q", self.lines, infer)["invalid"])
        infer.side_effect = OSError("offline")
        self.assertTrue(read_scope("scope", "q", self.lines, infer)["invalid"])

    def test_annotations_preserve_competitors_and_inputs(self):
        lines = [
            {"text": "Atlas opens Monday.", "date": "2026-01-01", "speaker": "Mira"},
            {"text": "Correction: Birch opens Tuesday.", "date": "2026-01-02", "speaker": "Lee"},
        ]
        original = copy.deepcopy(lines)
        cues = scope_annotations("When does Atlas open Monday, per Mira?", lines)
        self.assertEqual(len(cues), 2)
        self.assertIn("atlas", cues[0]["question_matches"])
        self.assertIn("atlas", cues[1]["question_anchors_missing"])
        self.assertIn("birch", cues[1]["other_qualifiers"])
        self.assertTrue(cues[1]["correction_cue"])
        self.assertTrue(cues[0]["speaker_in_question"])
        self.assertFalse(cues[1]["speaker_in_question"])
        self.assertEqual(lines, original)

    @patch("scope_reader.http.client.HTTPConnection")
    def test_single_request_and_shared_schema(self, connection):
        response = connection.return_value.getresponse.return_value
        response.status = 200
        content = {"count": 1, "slot0": {"status": "supported", "id": 0},
                   "slot1": {"status": "absent", "id": None}}
        response.read.return_value = json.dumps({"usage": {"total_tokens": 8}, "choices": [
            {"finish_reason": "stop", "message": {"content": json.dumps(content)}}]}).encode()
        for mode in ("contrast", "scope"):
            self.assertEqual(infer_scope(mode, "q", self.lines)["tokens"], 8)
            payload = json.loads(connection.return_value.request.call_args.args[2])
            self.assertEqual(payload["max_tokens"], 180)
            self.assertEqual(payload["response_format"]["json_schema"]["schema"], joint_schema(1))
            self.assertEqual(json.loads(payload["messages"][1]["content"])["question"], "q")
            excerpts = json.loads(payload["messages"][1]["content"])["excerpts"]
            self.assertEqual("lexical_cues" in excerpts[0], mode == "scope")
        self.assertEqual(connection.return_value.request.call_count, 2)
        self.assertEqual(connection.return_value.close.call_count, 2)


if __name__ == "__main__":
    unittest.main()
