import unittest

from reader import run, writer_shape


class WriterShape(unittest.TestCase):
    def test_singleton(self):
        lines = [dict(text="Mona locked the gate.", speaker="user", date="2026-01-01")]
        for mode in ("openframe", "polarity"):
            result = run(mode, "Who locked the gate?", lines)
            self.assertEqual(result["answer"], lines[0]["text"])
            self.assertEqual(result["evidence"], [0])
            self.assertNotIn("bindings", result)

    def test_mismatch_is_never_normalized(self):
        result = dict(answer="A", evidence=[0], bindings=[dict(text="B", evidence=[0])])
        self.assertIs(writer_shape(result), result)
