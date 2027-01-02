import sys
from pathlib import Path
import unittest
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).parent))
import router


def history(*texts):
    return [{"text": text, "speaker": "user", "date": "2026-02-01"} for text in texts]


class RouterTests(unittest.TestCase):
    def test_training_identity_is_stable(self):
        identity = router.training_identity()
        self.assertEqual(identity["examples"], len(router.training_examples()))
        self.assertEqual(len(identity["sha256"]), 64)
        router.trained.cache_clear()
        self.assertEqual(identity, router.training_identity())
        self.assertEqual(set(router.trained()[1]), {"grounded", "compact"})

    def test_uncertainty_and_resolution_order(self):
        q = "When did the orchard open?"
        doubt = "The opening date of the orchard is unclear."
        confirmation = "The opening date was verified as Monday for the orchard."
        self.assertEqual(router.route(q, history(doubt)), "compact")
        self.assertEqual(router.route(q, history(doubt, confirmation)), "grounded")
        self.assertEqual(router.route(q, history(confirmation, doubt)), "compact")
        self.assertEqual(router.route(q, history("The orchard opened on Monday.")), "grounded")

    def test_identity_and_multipart(self):
        self.assertEqual(router.route("Who exactly is Rowan?", history("Two people share the name Rowan.")),
                         "compact")
        self.assertEqual(router.route("When and where did the orchard open?", history("The orchard opened.")),
                         "compact")

    def test_dispatch_never_generates_abstention(self):
        sentinel = {"answer": "Monday", "evidence": [0], "tokens": 12}
        q = "When did the orchard open?"
        lines = history("The orchard opened on Monday.")
        with patch.object(router, "grounded", return_value=sentinel) as grounded, \
                patch.object(router, "compact") as compact:
            self.assertIs(router.router(q, lines), sentinel)
            grounded.assert_called_once_with(q, lines, router.infer)
            compact.assert_not_called()
        lines = history("The opening date of the orchard is unclear.")
        with patch.object(router, "compact", return_value=sentinel) as compact, \
                patch.object(router, "grounded") as grounded:
            self.assertIs(router.router(q, lines), sentinel)
            compact.assert_called_once_with(q, lines)
            grounded.assert_not_called()


if __name__ == "__main__":
    unittest.main()
