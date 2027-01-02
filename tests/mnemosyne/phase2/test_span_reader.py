from pathlib import Path
import json
import sys
import unittest
from unittest.mock import Mock, patch

sys.path.insert(0, str(Path(__file__).parent))
from span_reader import decode_selection, infer_spans, span_reader


def lines(*texts):
    return [{"text": t, "date": "2026-01-01", "speaker": "user"} for t in texts]


def body(content, tokens=11, finish="stop"):
    return {"choices": [{"finish_reason": finish, "message": {"content": content}}],
            "usage": {"total_tokens": tokens}}


class SpanReaderTests(unittest.TestCase):
    question = "Who owns Atlas and where does Atlas meet?"

    def test_ordered_bindings_use_exact_source_text(self):
        history = lines("Atlas meets in Rome.", "Mira owns Atlas.")
        infer = Mock(return_value={"ids": [1, 0], "tokens": 17})
        self.assertEqual(span_reader(self.question, history, infer), {
            "answer": "Mira owns Atlas.; Atlas meets in Rome.", "evidence": [0, 1],
            "tokens": 17, "bindings": [
                {"text": "Mira owns Atlas.", "evidence": [1]},
                {"text": "Atlas meets in Rome.", "evidence": [0]},
            ]})
        infer.assert_called_once_with(self.question, history)

    def test_shared_line_and_single_question(self):
        history = lines("Mira owns Atlas and meets in Rome.")
        out = span_reader(self.question, history, Mock(return_value={"ids": [0, 0], "tokens": 3}))
        self.assertEqual(out["evidence"], [0])
        self.assertEqual([b["evidence"] for b in out["bindings"]], [[0], [0]])
        out = span_reader("Who owns Atlas?", history, Mock(return_value={"ids": [0], "tokens": 2}))
        self.assertNotIn("bindings", out)
        self.assertEqual(out["answer"], history[0]["text"])

    def test_invalid_and_abstention(self):
        history = lines("Mira owns Atlas.")
        for selection in ([True, 0], [0, 9], [0], "0", [0, None]):
            with self.subTest(selection=selection):
                out = span_reader(self.question, history, Mock(return_value={"ids": selection, "tokens": 7}))
                self.assertEqual(out, {"answer": None, "evidence": [], "tokens": 7, "invalid": True})
        self.assertEqual(span_reader(self.question, history, Mock(return_value={"ids": None, "tokens": 8})),
                         {"answer": None, "evidence": [], "tokens": 8})
        self.assertTrue(span_reader(self.question, history, Mock(return_value={"tokens": 4}))["invalid"])
        self.assertTrue(span_reader(self.question, history, Mock(return_value={"ids": None}))["invalid"])

    def test_decode_rejects_malformed_protocol_and_counts_usage(self):
        for response in (body('{"ids":[0,true]}'), body('{"ids":[0,2]}'),
                         body('{"ids":[0,0],"answer":"x"}'), body("bad"),
                         body('{"ids":null}', finish="length")):
            with self.subTest(response=response):
                self.assertEqual(decode_selection(response, 2, 2),
                                 {"ids": None, "tokens": 11, "invalid": True})
        self.assertEqual(decode_selection(body('{"ids":null}'), 2, 2), {"ids": None, "tokens": 11})
        self.assertTrue(decode_selection(body('{"ids":[0]}', tokens=False), 1, 1)["invalid"])

    @patch("span_reader.http.client.HTTPConnection")
    def test_loopback_request_uses_schema_and_only_delivered_lines(self, connection):
        instance = connection.return_value
        response = instance.getresponse.return_value
        response.status = 200
        response.read.return_value = json.dumps(body('{"ids":[1,0]}')).encode()
        history = lines("Atlas meets in Rome.", "Mira owns Atlas.")
        self.assertEqual(infer_spans(self.question, history), {"ids": [1, 0], "tokens": 11})
        connection.assert_called_once_with("127.0.0.1", 18764, timeout=65)
        method, path, raw, headers = instance.request.call_args.args
        request = json.loads(raw)
        self.assertEqual((method, path), ("POST", "/v1/chat/completions"))
        self.assertEqual(request["response_format"]["type"], "json_schema")
        data = json.loads(request["messages"][1]["content"])
        self.assertEqual([e["text"] for e in data["excerpts"]], [l["text"] for l in history])
        self.assertEqual(len(data["questions"]), 2)
        instance.close.assert_called_once()

    @patch("span_reader.http.client.HTTPConnection")
    def test_http_failure_closes_connection(self, connection):
        connection.return_value.getresponse.return_value.status = 500
        with self.assertRaises(RuntimeError):
            infer_spans("Who owns Atlas?", lines("Mira owns Atlas."))
        connection.return_value.close.assert_called_once()


if __name__ == "__main__":
    unittest.main()
