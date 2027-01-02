"""Offline tests for segment routing and source index preservation."""
import json
import sys
import types
import unittest
from unittest.mock import Mock, patch

from segment_reader import counterfactual_parts, infer_joint, read_parts, retrieve_indices


def line(text):
    return {"text": text, "date": "2025-01-01", "speaker": "Owner"}


def supported(index, tokens=7):
    return {"slots": [{"status": "supported", "id": index}], "tokens": tokens}


class SegmentReaderTests(unittest.TestCase):
    def setUp(self):
        self.segment = Mock(return_value=["Who owns Atlas?", "When did Birch open?"])
        self.model = Mock(return_value=(["Who owns Atlas?", "When did Birch open?"], 13, False))
        modules = {
            "segment": types.SimpleNamespace(segment=self.segment),
            "segment_model": types.SimpleNamespace(model_parts=self.model),
        }
        self.modules = patch.dict(sys.modules, modules)
        self.modules.start()
        self.addCleanup(self.modules.stop)
        self.lines = [line("Mira owns Atlas."), line("Birch opened Tuesday.")]

    def test_segment_bindings_and_usage(self):
        infer = Mock(return_value={"slots": [supported(0)["slots"][0], supported(1)["slots"][0]],
                                   "tokens": 16})
        result = read_parts("segment", "question", self.lines, infer)
        self.assertEqual(result, {
            "answer": "Mira owns Atlas.; Birch opened Tuesday.", "evidence": [0, 1],
            "tokens": 16, "bindings": [
                {"text": "Mira owns Atlas.", "evidence": [0]},
                {"text": "Birch opened Tuesday.", "evidence": [1]},
            ]})
        self.model.assert_not_called()
        infer.assert_called_once_with(self.segment.return_value, self.lines)

    def test_blend_only_calls_model_when_unresolved(self):
        infer = Mock(return_value={"slots": [supported(0)["slots"][0]] * 2, "tokens": 7})
        read_parts("blend", "question", self.lines, infer)
        self.model.assert_not_called()
        self.segment.return_value = ["question"]
        infer.return_value = {"slots": [supported(0)["slots"][0]] * 2, "tokens": 14}
        result = read_parts("blend", "question", self.lines, infer)
        self.assertEqual(result["tokens"], 27)
        self.model.assert_called_once_with("question")

    def test_modelsplit_invalid_abstains_without_reasoning(self):
        self.model.return_value = ([], 11, True)
        infer = Mock()
        self.assertEqual(read_parts("modelsplit", "question", self.lines, infer),
                         {"answer": None, "evidence": [], "tokens": 11, "invalid": True})
        infer.assert_not_called()

    def test_missing_part_abstains_and_counts_all_calls(self):
        infer = Mock(return_value={"slots": [supported(0)["slots"][0],
            {"status": "absent", "id": None}], "tokens": 12})
        self.assertEqual(read_parts("segment", "question", self.lines, infer),
                         {"answer": None, "evidence": [], "tokens": 12})

    def test_invalid_index_and_usage(self):
        infer = Mock(return_value={"slots": [supported(20)["slots"][0],
                                            supported(0)["slots"][0]], "tokens": 10})
        self.assertEqual(read_parts("segment", "question", self.lines, infer),
                         {"answer": None, "evidence": [], "tokens": 10, "invalid": True})

    def test_isolated_retrieval_remaps_indices(self):
        self.lines = [line("noise " + str(i)) for i in range(8)] + self.lines
        self.assertEqual(retrieve_indices("Who owns Atlas?", self.lines), [8])
        self.assertEqual(retrieve_indices("When did Birch open?", self.lines), [9])
        infer = Mock(side_effect=[supported(0), supported(0)])
        result = read_parts("isolated", "question", self.lines, infer)
        self.assertEqual(result["evidence"], [8, 9])
        self.assertEqual([c.args[1] for c in infer.call_args_list],
                         [[self.lines[8]], [self.lines[9]]])

    @patch("slot_split.slots")
    def test_counterfactual_modes_preserve_exact_prefix(self, slots):
        question = "Please help. Who owns Atlas? When did Birch open?"
        slots.return_value = [question]
        self.segment.return_value = ["Who owns Atlas?", "When did Birch open?"]
        self.assertEqual(counterfactual_parts("joined", question),
                         ["Who owns Atlas? When did Birch open?"])
        self.assertEqual(counterfactual_parts("preserved", question),
                         ["Please help. Who owns Atlas?", "When did Birch open?"])
        infer = Mock(return_value={"slots": [supported(0)["slots"][0]] * 2, "tokens": 8})
        read_parts("preserved", question, self.lines, infer)
        infer.assert_called_once_with(["Please help. Who owns Atlas?", "When did Birch open?"], self.lines)

    @patch("slot_split.slots")
    def test_counterfactual_falls_back_when_not_exact_suffix(self, slots):
        question = "Please help. Who owns Atlas? When did Birch open?"
        slots.return_value = [question]
        self.segment.return_value = ["Who owns Atlas?", "When did Birch close?"]
        for mode in ("joined", "preserved"):
            self.assertEqual(counterfactual_parts(mode, question), [question])
        slots.return_value = ["First?", "Second?"]
        for mode in ("joined", "preserved"):
            self.assertEqual(counterfactual_parts(mode, question), ["First?", "Second?"])

    @patch("segment_reader.http.client.HTTPConnection")
    def test_request_uses_joint_slot_schema(self, connection):
        response = connection.return_value.getresponse.return_value
        response.status = 200
        response.read.return_value = json.dumps({
            "usage": {"total_tokens": 7}, "choices": [{"finish_reason": "stop",
            "message": {"content": json.dumps({"slot0": {"status": "supported", "id": 0},
                                               "slot1": {"status": "supported", "id": 1}})}}]
        }).encode()
        parts = self.segment.return_value
        self.assertEqual(infer_joint(parts, self.lines)["tokens"], 7)
        request = json.loads(connection.return_value.request.call_args.args[2])
        self.assertEqual(request["response_format"]["json_schema"]["schema"]["required"], ["slot0", "slot1"])
        self.assertEqual(json.loads(request["messages"][1]["content"])["questions"], parts)
        connection.return_value.close.assert_called_once()


if __name__ == "__main__":
    unittest.main()
