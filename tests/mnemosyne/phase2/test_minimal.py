import unittest
from minimal import minimal

def lines(*texts):
    return [{"text":t,"date":"2026-04-01","speaker":"user"} for t in texts]

def reply(answer, ids):
    return lambda q,l: {"answer":answer,"evidence":ids,"tokens":17}

class MinimalTests(unittest.TestCase):
    def test_proof_does_not_expand_history(self):
        history=lines("The workshop lead is Dana.","Dana reports to Mara.","Mara likes tea.")
        out=minimal("Who manages the workshop lead?",history,reply("Mara",[0,1]))
        self.assertEqual(out["evidence"],[0,1])
        self.assertEqual(out["tokens"],17)

    def test_redundant_citation_removed(self):
        history=lines("Thanks.","The workshop is at Cedar Hall.","Cedar Hall has a garden.")
        out=minimal("Where is the workshop?",history,reply("Cedar Hall",[0,1]))
        self.assertEqual(out["evidence"],[1])

    def test_correction_preserved(self):
        history=lines("The workshop is at Oak Hall.","Correction: the workshop is at Cedar Hall.")
        out=minimal("Where is the workshop?",history,reply("Cedar Hall",[0,1]))
        self.assertEqual(out["evidence"],[0,1])

    def test_arithmetic(self):
        history=lines("North received 12 kits.","South received 8 kits.")
        out=minimal("How many kits total for North and South?",history,reply("20",[0,1]))
        self.assertEqual(out["answer"],"20")
        self.assertEqual(out["evidence"],[0,1])

    def test_invalid_preserved(self):
        out=minimal("Where is the workshop?",lines("Unknown."),
                    lambda q,l: {"answer":None,"evidence":[],"tokens":5,"invalid":True})
        self.assertTrue(out["invalid"])

if __name__ == "__main__":
    unittest.main()
