"""Offline count routing and protocol checks."""
import json
import unittest
from unittest.mock import Mock, patch

from count_reader import _decode_count, predict_count, read_count


def response(value, tokens=7, finish="stop"):
    return {"usage": {"total_tokens": tokens}, "choices": [
        {"finish_reason": finish, "message": {"content": json.dumps(value)}}]}


class CountReaderTests(unittest.TestCase):
    def setUp(self):
        self.lines = [{"text": "Mira owns it.", "date": "", "speaker": ""},
                      {"text": "It is due Friday.", "date": "", "speaker": ""}]

    def test_question_only_syntax(self):
        for q, count in (("What are the owner and deadline for it?", 2),
                         ("What is the cost of research and development?", 1),
                         ("What is the name of Smith and Jones?", 1)):
            self.assertEqual(predict_count("countsyntax", q),
                             {"count": count, "tokens": 0, "invalid": False})

    def test_scopes_parallel_requests_and_objects(self):
        positive = (
            "For the project, what are the owner and deadline?",
            "Regarding the event, what are the coordinator and contingency?",
            "List the coordinator and the contingency.",
            "Identify the coordinator and describe the contingency.",
            "Who owns it? When is it due?",
            "What is its cost; where is it located?",
        )
        negative = (
            "For the project, what is the cost of design and construction?",
            "What is the name of the owner and the manager?",
            "What is the budget for research and development?",
            "What is the location with a desk and a chair?",
            "What is the name of Smith and Jones?",
        )
        for q in positive:
            with self.subTest(q=q):
                self.assertEqual(predict_count("countsyntax", q)["count"], 2)
        for q in negative:
            with self.subTest(q=q):
                self.assertEqual(predict_count("countsyntax", q)["count"], 1)

    def test_invalid_count_preserves_usage(self):
        for body in (response({"count": True}), response({"count": 3}),
                     response({"count": 1}, finish="length"), response({"count": 1}, tokens=0)):
            self.assertTrue(_decode_count(body)["invalid"])
        predict = Mock(return_value=response({"count": 3}))
        infer = Mock()
        result = read_count("countmodel", "q", self.lines, infer, predict)
        self.assertEqual(result.pop("countTrace"), {"count": None, "tokens": 7, "invalid": True})
        self.assertEqual(result, {"answer": None, "evidence": [], "tokens": 7, "invalid": True})
        infer.assert_not_called()
        predict.assert_called_once_with("q")

    def test_two_requires_independent_slots(self):
        infer = Mock(return_value={"count": 2, "slots": [
            {"status": "supported", "id": 0}, {"status": "supported", "id": 1}], "tokens": 11})
        count = Mock(return_value=response({"count": 2}))
        result = read_count("countmodel", "q", self.lines, infer, count)
        self.assertEqual(result["tokens"], 18)
        self.assertEqual(len(result["bindings"]), 2)
        infer.return_value["slots"][1]["id"] = 0
        result = read_count("countmodel", "q", self.lines, infer, count)
        self.assertTrue(result["invalid"])
        self.assertEqual(result["tokens"], 18)

    @patch("count_reader._post")
    def test_model_count_sends_question_only(self, post):
        post.return_value = response({"count": 1})
        self.assertEqual(predict_count("countmodel", "q")["count"], 1)
        request = post.call_args.args[0]
        self.assertEqual(request["messages"][1]["content"], "q")
        self.assertEqual(request["response_format"]["json_schema"]["schema"]["properties"]["count"]["enum"], [1, 2])

    def test_single_preserves_rolebind_abstention(self):
        infer = Mock(return_value={"count": 1, "slots": [{"status": "absent", "id": None}], "tokens": 6})
        result = read_count("countmodel", "q", self.lines, infer, lambda _: response({"count": 1}))
        self.assertEqual(result.pop("countTrace"), {"count": 1, "tokens": 7, "invalid": False})
        self.assertEqual(result, {"answer": None, "evidence": [], "tokens": 13})
        infer.assert_called_once()


if __name__ == "__main__":
    unittest.main()
