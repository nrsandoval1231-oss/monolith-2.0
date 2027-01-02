import json
from pathlib import Path
import sys
import unittest
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).parent))
import compact


def line(text, speaker="user"):
    return {"text": text, "date": "2026-01-01", "speaker": speaker}


class CompactTests(unittest.TestCase):
    def test_remap_and_preserve_speaker(self):
        history = [line("ChatGPT · Imported chat"), line("I suggest Cedar.", "assistant"),
                   line("I booked Oak.")]
        response = {"status": "supported", "answer": "Oak was booked.", "evidence": [1]}
        with patch.object(compact, "request", return_value=(response, 23)) as request:
            result = compact.compact("What was booked?", history)
        self.assertEqual(result, {"answer": "Oak was booked.", "evidence": [2], "tokens": 23})
        excerpts = request.call_args.args[1]["excerpts"]
        self.assertEqual(excerpts[0]["speaker"], "assistant")
        self.assertEqual(excerpts[1]["id"], 1)
        self.assertEqual(request.call_count, 1)

    def test_multipart_and_rationale(self):
        answer = "Yes, approval was recorded and the shipment arrived."
        with patch.object(compact, "request", return_value=(
                {"status": "supported", "answer": answer, "evidence": [0, 1]}, 9)):
            result = compact.compact("Was it approved and delivered?", [line("Approved."), line("Arrived.")])
        self.assertEqual(result["answer"], answer)
        self.assertEqual(result["evidence"], [0, 1])

    def test_abstentions_and_invalid(self):
        for status in ("insufficient", "conflict"):
            with patch.object(compact, "request", return_value=(
                    {"status": status, "answer": None, "evidence": []}, 8)):
                self.assertEqual(compact.compact("Who?", [line("Unclear.")]),
                                 {"answer": None, "evidence": [], "tokens": 8})
        for response in [None, {"status": "supported", "answer": "X", "evidence": [True]},
                         {"status": "supported", "answer": "X", "evidence": [99]},
                         {"status": "supported", "answer": "X", "evidence": []},
                         {"status": "conflict", "answer": "X", "evidence": []},
                         {"status": "supported", "answer": " ", "evidence": [0]}]:
            with self.subTest(response=response), patch.object(compact, "request", return_value=(response, 5)):
                result = compact.compact("Who?", [line("X")])
                self.assertTrue(result["invalid"])
                self.assertIsNone(result["answer"])

    def test_header_only_avoids_request(self):
        with patch.object(compact, "request") as request:
            self.assertEqual(compact.compact("Who?", [line("ChatGPT · Imported chat")])["tokens"], 0)
        request.assert_not_called()


if __name__ == "__main__":
    unittest.main()
