import unittest

from timegraph import timegraph


def lines(*texts):
    return [{"text": t, "date": f"2026-01-{i+1:02}", "speaker": "user"}
            for i, t in enumerate(texts)]


class TimeGraphTests(unittest.TestCase):
    def test_explicit_chain(self):
        out = timegraph("Who is the manager of the owner of Cedar?", lines(
            "Cedar's owner is Mira.", "Mira's manager is Elena.",
            "Birch's owner is Theo."))
        self.assertEqual(out["answer"], "Elena")
        self.assertEqual(out["evidence"], [0, 1])

    def test_revision_and_as_of(self):
        data = lines("Cedar's owner is Mira.", "Correction: Cedar's owner is now Theo.")
        self.assertEqual(timegraph("Who is Cedar's owner?", data)["answer"], "Theo")
        old = timegraph("Who is Cedar's owner as of 2026-01-01?", data)
        self.assertEqual(old["answer"], "Mira")
        self.assertEqual(old["evidence"], [0])

    def test_conflict_and_uncertainty(self):
        for second in ("Cedar's owner is Theo.", "Cedar's owner is possibly Theo."):
            self.assertIsNone(timegraph("Who is Cedar's owner?", lines(
                "Cedar's owner is Mira.", second))["answer"])

    def test_denial_and_contrast(self):
        self.assertIsNone(timegraph("Who is Cedar's owner?", lines(
            "Cedar's owner is Mira.", "Cedar's owner is not Mira."))["answer"])
        out = timegraph("Who is Cedar's owner?", lines(
            "Cedar's owner is Mira.", "Cedar's owner is Theo, not Mira."))
        self.assertEqual(out["answer"], "Theo")
        self.assertEqual(out["evidence"], [1])

    def test_no_identity_from_shared_tokens(self):
        out = timegraph("Who is the manager of the owner of Cedar?", lines(
            "Cedar's owner is Mira.", "My friend Mira's manager is Elena."))
        self.assertIsNone(out["answer"])

    def test_active_predicate(self):
        out = timegraph("Who manages Cedar?", lines(
            "Mira manages Cedar.", "Correction: Theo manages Cedar."))
        self.assertEqual(out["answer"], "Theo")
        self.assertEqual(out["evidence"], [1])

    def test_active_denial(self):
        out = timegraph("Who manages Cedar?", lines(
            "Mira manages Cedar.", "Mira does not manage Cedar."))
        self.assertIsNone(out["answer"])

    def test_unhandled(self):
        self.assertIsNone(timegraph("How many seats are there?", []))


if __name__ == "__main__":
    unittest.main()
