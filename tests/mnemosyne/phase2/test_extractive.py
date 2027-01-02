from pathlib import Path
import sys
import unittest
from unittest.mock import Mock

sys.path.insert(0, str(Path(__file__).parent))
from extractive import extractive


def lines(*texts):
    return [{"text": t, "date": "2026-01-01", "speaker": "user"} for t in texts]


def reply(answer, ids, tokens=4):
    return {"answer": answer, "evidence": ids, "tokens": tokens}


class ExtractiveTests(unittest.TestCase):
    question = "Who owns Atlas and where does Atlas meet?"

    def test_minimal_support_and_usage(self):
        history = lines("Mira owns Atlas.", "Atlas meets in Rome.", "Mira meets in Rome.")
        infer = Mock(side_effect=[reply("Mira", [0, 2]), reply("Rome", [1, 2], 8)])
        self.assertEqual(extractive(self.question, history, infer), reply("Mira; Rome", [2], 12))
        self.assertEqual(infer.call_count, 2)

    def test_whole_phrase_in_cited_text_required(self):
        history = lines("Miram owns Atlas.", "Atlas meets in Rome.")
        infer = Mock(side_effect=[reply("Mira", [0]), reply("Rome", [1])])
        self.assertEqual(extractive(self.question, history, infer), reply(None, [], 8))
        infer = Mock(side_effect=[reply("2026-01-01", [0]), reply("Rome", [1])])
        self.assertEqual(extractive(self.question, history, infer), reply(None, [], 8))

    def test_null_is_data_only_when_present(self):
        history = lines('The label is "null".', "Atlas meets in Rome.")
        infer = Mock(side_effect=[reply("null", [0]), reply("Rome", [1])])
        self.assertEqual(extractive(self.question, history, infer), reply("null; Rome", [0, 1], 8))
        infer = Mock(side_effect=[reply("null", [1]), reply("Rome", [1])])
        self.assertEqual(extractive(self.question, history, infer), reply(None, [], 8))

    def test_invalid_propagates_and_all_usage_counted(self):
        for bad in [{**reply(None, [], 6), "invalid": True}, reply("Mira", [True], 6),
                    {"evidence": [], "tokens": 6}, reply("Mira", [99], 6)]:
            with self.subTest(bad=bad):
                infer = Mock(side_effect=[bad, reply("Rome", [1], 8)])
                out = extractive(self.question, lines("Mira owns Atlas.", "Rome."), infer)
                self.assertEqual(out, {"answer": None, "evidence": [], "tokens": 14, "invalid": True})

    def test_unsplit_uses_grounded(self):
        infer = Mock(return_value=reply("Mira", [0]))
        self.assertEqual(extractive("Who owns Atlas?", lines("Mira owns Atlas."), infer),
                         reply("Mira", [0]))
        infer.assert_called_once()


if __name__ == "__main__":
    unittest.main()
