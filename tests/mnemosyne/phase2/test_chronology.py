import unittest
from grounded import compute, facts

def run(question, *texts):
    lines=[{"text":t,"date":"2026-04-20","speaker":"user"} for t in texts]
    direct,_=facts(question,lines)
    return compute(question,lines,direct)

class ChronologyTests(unittest.TestCase):
    def test_reversed_direction(self):
        out=run("How many days from kiln start to kiln end?",
                "The kiln started on 2026-04-10.","The kiln ended on 2026-04-01.")
        self.assertIsNone(out["answer"])

    def test_forward_direction(self):
        out=run("How many days from kiln start to kiln end?",
                "The kiln ended on 2026-04-10.","The kiln started on 2026-04-01.")
        self.assertEqual(out["answer"],"9")
        self.assertEqual(out["evidence"],[0,1])

    def test_undirected_difference(self):
        out=run("How many days between kiln start and kiln end?",
                "The kiln started on 2026-04-10.","The kiln ended on 2026-04-01.")
        self.assertEqual(out["answer"],"9")

    def test_distinct_events_with_shared_words(self):
        out=run("How many days from kiln inspection to kiln repair?",
                "The kiln inspection was on 2026-04-10.","The kiln repair was on 2026-04-01.")
        self.assertIsNone(out["answer"])

    def test_unresolved_direction_abstains(self):
        out=run("How many days from kiln to kiln?",
                "The kiln started on 2026-04-10.","The kiln ended on 2026-04-01.")
        self.assertIsNone(out["answer"])

if __name__ == "__main__":
    unittest.main()
