from pathlib import Path
import json
import sys
import unittest
from unittest.mock import Mock, patch

sys.path.insert(0, str(Path(__file__).parent))
from segment_model import candidates, decode, infer, model_parts


def body(content, tokens=17, finish="stop"):
    return {"usage": {"total_tokens": tokens},
            "choices": [{"finish_reason": finish, "message": {"content": content}}]}


class SegmentModelTests(unittest.TestCase):
    def test_exact_source_fragments(self):
        self.assertEqual(candidates(" Who owns Atlas? Where does Atlas meet? "),
                         [("Who owns Atlas?", "Where does Atlas meet?")])
        self.assertEqual(candidates("Who owns Atlas and where does Atlas meet?"),
                         [("Who owns Atlas", "where does Atlas meet?")])

    def test_introductory_context_is_preserved(self):
        q = "A few logistics. Who signed the lease? When was the deposit paid?"
        self.assertEqual(candidates(q), [("A few logistics. Who signed the lease?",
                                          "When was the deposit paid?")])

    def test_unsafe_or_uncertain_boundaries_stay_intact(self):
        for question in ("For Atlas, who owns it and where does it meet?",
                         "Who owns Atlas? Where does it meet?",
                         "Who owns Atlas? Where does Atlas meet? When does it start?",
                         "Who knows \"what and where\"?", "Who owns Atlas?"):
            with self.subTest(question=question), patch("segment_model.infer") as call:
                self.assertEqual(model_parts(question), ([question], 0, False))
                call.assert_not_called()

    def test_model_can_decline_and_fail_closed(self):
        question = "Who owns Atlas? Where does Atlas meet?"
        for decision in ((None, 11, False), (None, 12, True)):
            with patch("segment_model.infer", return_value=decision):
                self.assertEqual(model_parts(question), ([question], decision[1], decision[2]))
        with patch("segment_model.infer", return_value=(0, 19, False)):
            self.assertEqual(model_parts(question),
                             (["Who owns Atlas?", "Where does Atlas meet?"], 19, False))

    def test_strict_protocol_and_usage(self):
        self.assertEqual(decode(body('{"index":0}'), 1), (0, 17, False))
        self.assertEqual(decode(body('{"index":null}'), 1), (None, 17, False))
        for content in ('{"index":true}', '{"index":1}', '{"index":-1}',
                        '{"index":0,"answer":"x"}', 'bad', '[]'):
            self.assertEqual(decode(body(content), 1), (None, 17, True))
        self.assertEqual(decode(body('{"index":0}', finish="length"), 1), (None, 17, True))
        self.assertEqual(decode(body('{"index":0}', tokens=True), 1), (None, 0, True))
        self.assertEqual(decode(None, 1), (None, 0, True))

    @patch("segment_model.http.client.HTTPConnection")
    def test_loopback_request_and_cleanup(self, factory):
        connection = factory.return_value
        connection.getresponse.return_value.status = 200
        connection.getresponse.return_value.read.return_value = json.dumps(
            body('{"index":0}')).encode()
        self.assertEqual(infer("Who owns Atlas? Where does Atlas meet?",
                               [("Who owns Atlas?", "Where does Atlas meet?")]), (0, 17, False))
        factory.assert_called_once_with("127.0.0.1", 18764, timeout=65)
        args = connection.request.call_args.args
        self.assertEqual(args[:2], ("POST", "/v1/chat/completions"))
        self.assertEqual(json.loads(args[2])["response_format"]["type"], "json_schema")
        connection.close.assert_called_once()

    @patch("segment_model.http.client.HTTPConnection")
    def test_transport_failure(self, factory):
        factory.return_value.getresponse.side_effect = OSError("unavailable")
        self.assertEqual(infer("question", [("a", "b")]), (None, 0, True))
        factory.return_value.close.assert_called_once()


if __name__ == "__main__":
    unittest.main()
