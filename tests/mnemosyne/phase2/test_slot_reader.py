from pathlib import Path
import json
import sys
import unittest
from unittest.mock import Mock, patch

sys.path.insert(0, str(Path(__file__).parent))
from slot_reader import decode_slots, infer_slots, slot_reader


def lines(*texts):
    return [{"text": t, "date": "2026-01-01", "speaker": "user"} for t in texts]


def decision(status="supported", index=0):
    return {"status": status, "id": index}


def body(content, tokens=12, finish="stop"):
    return {"choices": [{"finish_reason": finish, "message": {"content": content}}],
            "usage": {"total_tokens": tokens}}


class SlotReaderTests(unittest.TestCase):
    question = "Who owns Atlas and where does Atlas meet?"

    def test_ordered_full_source_bindings(self):
        history = lines("Atlas meets in Rome.", "Mira owns Atlas.")
        out = slot_reader(self.question, history, Mock(return_value={
            "slots": [decision(index=1), decision(index=0)], "tokens": 12}))
        self.assertEqual(out, {"answer": "Mira owns Atlas.; Atlas meets in Rome.",
            "evidence": [0, 1], "tokens": 12, "bindings": [
                {"text": "Mira owns Atlas.", "evidence": [1]},
                {"text": "Atlas meets in Rome.", "evidence": [0]}]})

    def test_any_non_supported_slot_abstains(self):
        for status in ("absent", "ambiguous", "outdated"):
            with self.subTest(status=status):
                out = slot_reader(self.question, lines("Mira owns Atlas."), Mock(return_value={
                    "slots": [decision(), decision(status, None)], "tokens": 9}))
                self.assertEqual(out, {"answer": None, "evidence": [], "tokens": 9})

    def test_invalid_status_index_and_count_fail_closed(self):
        for decisions in ([decision()], [decision(), decision(index=True)],
                          [decision(), decision(index=99)], [decision(), decision("absent", 0)],
                          [decision(), decision("other", None)]):
            with self.subTest(decisions=decisions):
                out = slot_reader(self.question, lines("Mira owns Atlas."), Mock(return_value={
                    "slots": decisions, "tokens": 5}))
                self.assertEqual(out, {"answer": None, "evidence": [], "tokens": 5, "invalid": True})

    def test_protocol_preserves_usage(self):
        valid = json.dumps({"slot0": decision(), "slot1": decision("absent", None)})
        self.assertEqual(decode_slots(body(valid), 2, 1), {
            "slots": [decision(), decision("absent", None)], "tokens": 12})
        for response in (body("bad"), body(valid, finish="length"),
                         body('{"slot0":{"status":"supported","id":true}}')):
            self.assertEqual(decode_slots(response, 2, 1), {
                "slots": None, "tokens": 12, "invalid": True})

    @patch("slot_reader.http.client.HTTPConnection")
    def test_request_schema_and_source_only(self, connection):
        instance = connection.return_value
        response = instance.getresponse.return_value
        response.status = 200
        response.read.return_value = json.dumps(body(json.dumps({
            "slot0": decision(), "slot1": decision("absent", None)}))).encode()
        infer_slots(self.question, lines("Mira owns Atlas."))
        connection.assert_called_once_with("127.0.0.1", 18764, timeout=65)
        method, path, raw, headers = instance.request.call_args.args
        request = json.loads(raw)
        self.assertEqual((method, path), ("POST", "/v1/chat/completions"))
        self.assertEqual(set(request["response_format"]["json_schema"]["schema"]["required"]),
                         {"slot0", "slot1"})
        self.assertEqual(len(json.loads(request["messages"][1]["content"])["excerpts"]), 1)
        instance.close.assert_called_once()


if __name__ == "__main__":
    unittest.main()
