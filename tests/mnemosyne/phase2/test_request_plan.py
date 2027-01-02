"""Offline checks for question-only planning."""
import json
import unittest
from unittest.mock import patch, MagicMock

import request_plan as planner


def response(parts, usage=42, finish="stop"):
    return {"usage": {"total_tokens": usage}, "choices": [
        {"finish_reason": finish, "message": {"content": json.dumps({"parts": parts})}}
    ]}


class RequestPlanTests(unittest.TestCase):
    def test_shared_context_can_be_repeated(self):
        question = "For Cedar in May, what was the cost and who approved it?"
        parts = ["For Cedar in May, what was the cost?", "For Cedar in May, who approved it?"]
        self.assertEqual(planner.decode(question, response(parts)), (parts, 42, False))

    def test_single_preserves_exact_question(self):
        question = 'Who wrote "Who and What"?'
        self.assertEqual(planner.decode(question, response([question])), ([question], 42, False))
        self.assertTrue(planner.decode(question, response(['Who wrote "Who"?']))[2])

    def test_rejects_invented_or_omitted_content(self):
        question = "What was the cost and who approved it?"
        for parts in (["What was the cost?", "Who approved Bob?"],
                      ["What was the cost?", "Who approved?"],
                      ["What was the cost?", "What was the cost?"],
                      [], [question, question, question]):
            with self.subTest(parts=parts):
                self.assertEqual(planner.decode(question, response(parts)), ([question], 42, True))

    def test_rejects_incomplete_protocol_and_preserves_usage(self):
        question = "Is it ready?"
        for body, tokens in ((response([question], finish="length"), 42),
                             (response([question], usage=0), 0),
                             ({"usage": {"total_tokens": 9}, "choices": []}, 9),
                             (None, 0)):
            self.assertEqual(planner.decode(question, body), ([question], tokens, True))

    @patch("request_plan.http.client.HTTPConnection")
    def test_every_question_uses_question_only_loopback(self, connection):
        question = 'What did Jo mean by "why now"?'
        client = connection.return_value
        reply = client.getresponse.return_value
        reply.status = 200
        reply.read.return_value = json.dumps(response([question])).encode()
        self.assertEqual(planner.request_plan(question), ([question], 42, False))
        connection.assert_called_once_with("127.0.0.1", 18764, timeout=65)
        method, path, payload, headers = client.request.call_args.args
        self.assertEqual((method, path), ("POST", "/v1/chat/completions"))
        request = json.loads(payload)
        self.assertEqual(json.loads(request["messages"][1]["content"]), {"question": question})
        self.assertEqual(request["response_format"]["type"], "json_schema")
        client.close.assert_called_once()

    @patch("request_plan.http.client.HTTPConnection")
    def test_connection_failure_is_invalid(self, connection):
        connection.return_value.request.side_effect = OSError("offline")
        self.assertEqual(planner.request_plan("Ready?"), (["Ready?"], 0, True))
        connection.return_value.close.assert_called_once()


if __name__ == "__main__":
    unittest.main()
