"""Offline protocol tests for the source-index reader."""
import json
import unittest
from unittest.mock import Mock, patch

from index_reader import decode_index, index_schema, infer_index, read_index


def response(first=0, second="unrequested", tokens=12, finish="stop"):
    return {"usage": {"total_tokens": tokens}, "choices": [{
        "finish_reason": finish, "message": {"content": json.dumps({"first": first, "second": second})}
    }]}


class IndexReaderTests(unittest.TestCase):
    def setUp(self):
        self.lines = [{"text": "Mira owns the project.", "date": "2026-01-01", "speaker": "Owner"},
                      {"text": "The deadline is Friday.", "date": "2026-01-02", "speaker": "Owner"}]

    def test_schema_exact_ids_and_sentinels(self):
        schema = index_schema(2, True)
        self.assertEqual(schema["properties"]["first"]["enum"], [0, 1, "missing"])
        self.assertEqual(schema["properties"]["second"]["enum"], [0, 1, "missing"])
        self.assertIn("unrequested", index_schema(2)["properties"]["second"]["enum"])
        self.assertFalse(schema["additionalProperties"])

    def test_decode_rejects_invalid_transport_and_choices(self):
        for body in (response(True), response(-1), response(2), response("unrequested"),
                     response(second=False), response(second="unknown"), response(tokens=0),
                     response(finish="length"), {}, None):
            self.assertTrue(decode_index(body, 2)["invalid"])
        self.assertTrue(decode_index(response(), 2, True)["invalid"])
        self.assertEqual(decode_index(response(), 2)["choices"], [0, "unrequested"])
        self.assertEqual(decode_index(response(finish="length"), 2)["tokens"], 12)

    @patch("index_reader.segment")
    def test_gated_explicit_parts_require_second(self, segment):
        segment.return_value = ["Who owns it?", "When is it due?"]
        infer = Mock(return_value={"choices": [0, 1], "tokens": 9})
        result = read_index("indexedgate", "full question", self.lines, infer)
        infer.assert_called_once_with("full question", self.lines, segment.return_value)
        self.assertEqual(result["bindings"], [
            {"text": self.lines[0]["text"], "evidence": [0]},
            {"text": self.lines[1]["text"], "evidence": [1]}])
        infer.return_value = {"choices": [0, "unrequested"], "tokens": 9}
        self.assertTrue(read_index("indexedgate", "full question", self.lines, infer)["invalid"])

    @patch("index_reader.segment")
    def test_joint_and_valid_missing(self, segment):
        segment.return_value = ["q"]
        infer = Mock(return_value={"choices": [0, "missing"], "tokens": 8})
        self.assertEqual(read_index("indexedgate", "q", self.lines, infer),
                         {"answer": None, "evidence": [], "tokens": 8})
        infer.assert_called_once_with("q", self.lines, None)
        segment.reset_mock()
        infer.return_value = {"choices": [1, "unrequested"], "tokens": 8}
        self.assertEqual(read_index("indexed", "q", self.lines, infer)["evidence"], [1])
        segment.assert_not_called()

    def test_fail_closed_and_usage(self):
        for choices in ([True, 0], [0, 9], ["unrequested", 0], [0], [0, None]):
            result = read_index("indexed", "q", self.lines,
                                lambda *_: {"choices": choices, "tokens": 5})
            self.assertEqual(result, {"answer": None, "evidence": [], "tokens": 5, "invalid": True})
        def unavailable(*_):
            raise OSError("offline")
        self.assertTrue(read_index("indexed", "q", self.lines, unavailable)["invalid"])
        self.lines[0]["text"] = " "
        self.assertTrue(read_index("indexed", "q", self.lines,
                                   lambda *_: {"choices": [0, "unrequested"], "tokens": 5})["invalid"])
        with self.assertRaises(ValueError):
            read_index("other", "q", self.lines)

    @patch("index_reader.http.client.HTTPConnection")
    def test_request_contains_full_question_and_single_schema(self, connection):
        reply = connection.return_value.getresponse.return_value
        reply.status = 200
        reply.read.return_value = json.dumps(response(0, 1)).encode()
        self.assertEqual(infer_index("full question", self.lines, ["a?", "b?"])["choices"], [0, 1])
        connection.assert_called_once_with("127.0.0.1", 18764, timeout=65)
        payload = json.loads(connection.return_value.request.call_args.args[2])
        data = json.loads(payload["messages"][1]["content"])
        self.assertEqual(data["question"], "full question")
        self.assertEqual(data["requests"], ["a?", "b?"])
        self.assertEqual(payload["response_format"]["json_schema"]["schema"], index_schema(2, True))
        connection.return_value.close.assert_called_once()


if __name__ == "__main__":
    unittest.main()
