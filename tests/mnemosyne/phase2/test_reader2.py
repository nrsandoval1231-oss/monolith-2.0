import json
import subprocess
import sys
import unittest
from pathlib import Path
sys.path.insert(0,str(Path(__file__).parent))
from reason import symbolic
from reader import run

def lines(*texts):
    return [{"text":t,"date":"2026-04-01","speaker":"user"} for t in texts]

class ReaderTests(unittest.TestCase):
    def check(self,q,history,answer,evidence):
        got=symbolic(q,lines(*history))
        self.assertEqual(got["answer"],answer)
        self.assertEqual(got["evidence"],evidence)

    def test_correction(self):
        self.check("Who was assigned to the workshop?",
                   ["Luis was assigned to the workshop.","Correction: Dana was assigned to the workshop."],
                   "Dana",[1])

    def test_join(self):
        self.check("Who manages the person assigned to the workshop?",
                   ["Mara assigned the workshop to Luis.","Luis reports to Dana."],"Dana",[0,1])

    def test_attribution(self):
        self.check("Who assigned the workshop to Luis?",["Mara assigned the workshop to Luis."],"Mara",[0])
        self.check("Who did Mara assign the workshop?",["Mara assigned the workshop to Luis."],"Luis",[0])

    def test_elapsed(self):
        self.check("How many days between the workshop started and the visit ended?",
                   ["The workshop started on 2026-03-02.","The visit ended on 2026-03-09."],"7",[0,1])

    def test_sum(self):
        self.check("How many chairs in total?",["Hall A has 12 chairs.","Hall B has 8 chairs."],"20",[0,1])

    def test_conditional(self):
        self.check("Can Luis deliver the supplies?",
                   ["If Mara approves the shipment, Luis may deliver the supplies.",
                    "Mara approved the shipment."],"Yes",[0,1])
        self.check("Can Luis deliver the supplies?",
                   ["If Mara approves the shipment, Luis may deliver the supplies."],None,[])

    def test_location_and_role(self):
        self.check("Where is the workshop?",["The workshop takes place at Cedar Hall."],"Cedar Hall",[0])
        self.check("Who is responsible for the visit?",["Dana is responsible for the visit."],"Dana",[0])
        self.check("Where was the workshop held?",["The workshop was held at Cedar Hall."],"Cedar Hall",[0])

    def test_conflicts_and_missing(self):
        self.check("Who manages Luis?",["Dana manages Luis.","Mara manages Luis."],None,[])
        self.check("Who manages Luis?",["Dana manages Ada."],None,[])

    def test_modes(self):
        history=lines("Mara assigned the workshop to Luis.","Luis reports to Dana.")
        for mode in ("symbolic","statistical","neural","hybrid"):
            got=run(mode,"Who manages the person assigned to the workshop?",history)
            self.assertEqual(got["answer"],"Dana")
            self.assertEqual(got["evidence"],[0,1])

    def test_jsonl(self):
        script=Path(__file__).with_name("reader.py")
        row={"question":"Who manages Luis?","lines":lines("Dana manages Luis.")}
        proc=subprocess.run([sys.executable,"-u",str(script),"symbolic"],
            input=json.dumps(row)+"\n",text=True,capture_output=True,check=True)
        self.assertEqual(json.loads(proc.stdout)["answer"],"Dana")

    def test_malformed_input_fails(self):
        script=Path(__file__).with_name("reader.py")
        proc=subprocess.run([sys.executable,"-u",str(script),"symbolic"],
            input='{"question":',text=True,capture_output=True)
        self.assertNotEqual(proc.returncode,0)
        self.assertEqual(proc.stdout,"")

if __name__ == "__main__":
    unittest.main()
