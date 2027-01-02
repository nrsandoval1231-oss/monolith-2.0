from pathlib import Path
import sys
import unittest
from unittest.mock import Mock

sys.path.insert(0, str(Path(__file__).parent))
from decompose import clauses, decompose


def lines(*texts):
    return [{"text": t, "date": "2026-01-01", "speaker": "user"} for t in texts]


def reply(answer, ids, tokens=7):
    return {"answer": answer, "evidence": ids, "tokens": tokens}


class DecomposeTests(unittest.TestCase):
    def test_separate_sentences_require_complete_interrogatives(self):
        self.assertEqual(clauses("When is pickup? Where is dropoff?"),
                         ["When is pickup?", "Where is dropoff?"])
        self.assertEqual(clauses("When is pickup? Think carefully."), [])

    def test_coordinated_questions_keep_original_indices_and_usage(self):
        history = lines("ChatGPT · Imported chat", "Mira owns Atlas.", "Atlas meets in Rome.")
        infer = Mock(side_effect=[reply("Mira", [0]), reply("Rome", [1], 11)])
        out = decompose("Who owns Atlas and where does Atlas meet?", history, infer)
        self.assertEqual(out, reply("Mira; Rome", [1, 2], 18))
        self.assertEqual([c.args[0] for c in infer.call_args_list],
                         ["Who owns Atlas?", "where does Atlas meet?"])

    def test_carry_topic_into_both_questions(self):
        self.assertEqual(clauses("Regarding my car, who fixed it and when was it sold?"),
                         ["Regarding my car, who fixed it?", "Regarding my car, when was it sold?"])

    def test_abstains_if_either_answer_missing(self):
        infer = Mock(side_effect=[reply("Mira", [0]), reply(None, [], 9)])
        self.assertEqual(decompose("Who owns Atlas and where is Atlas?",
                                   lines("Mira owns Atlas."), infer), reply(None, [], 16))

    def test_malformed_is_invalid(self):
        for bad in [None, reply("Mira", [True]), reply("Mira", [9]),
                    reply("Mira", []), reply(None, [0]), reply(" ", [0]),
                    reply("Mira", [0], -1), {**reply(None, []), "invalid": True}]:
            with self.subTest(bad=bad):
                out = decompose("Who owns Atlas and where is Atlas?", lines("Mira owns Atlas."), Mock(return_value=bad))
                self.assertTrue(out["invalid"])
                self.assertIsNone(out["answer"])
                self.assertEqual(out["evidence"], [])

    def test_lists_and_simple_questions_use_grounded(self):
        self.assertEqual(clauses("Who owns Atlas and Beacon?"), [])
        infer = Mock(return_value=reply("Mira", [0]))
        self.assertEqual(decompose("Who owns Atlas?", lines("Mira owns Atlas."), infer),
                         reply("Mira", [0]))
        infer.assert_called_once()

    def test_deterministic_clause_does_not_invent_usage(self):
        infer = Mock(return_value=reply("Mira", [0], 5))
        out = decompose("Who owns Atlas and where is Atlas?", lines("Mira owns Atlas."), infer)
        self.assertEqual(out, reply("Mira; Mira", [0], 10))


if __name__ == "__main__":
    unittest.main()
