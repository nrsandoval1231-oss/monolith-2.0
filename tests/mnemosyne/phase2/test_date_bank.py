import json
import subprocess
import sys
import tempfile
import unittest
from collections import Counter
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from date_bank import CONDITIONS, ROWS, generate


class DateBankTests(unittest.TestCase):
    def test_crossed_cases(self):
        bank, labels = generate(61001)
        self.assertEqual((bank, labels), generate(61001))
        self.assertNotEqual(bank, generate(61002)[0])
        self.assertEqual(len(bank), 48)
        self.assertEqual(Counter((x["scenario"], x["condition"]) for x in labels),
                         Counter((i, c) for i in range(8) for c in CONDITIONS))
        groups = {}
        for row, label in zip(bank, labels):
            i, c = label["scenario"], label["condition"]
            groups[i, c] = row
            self.assertEqual(row["id"], label["id"])
            supported = c in ("direct", "reversed", "report_distraction")
            self.assertEqual(row["expected"] is not None, supported)
            self.assertEqual(label["answerability"], "answerable" if supported else "missing")
            self.assertEqual(len(row["required"]), 2)
            self.assertEqual({r["session"] for r in row["required"]}, {0, 1})
            self.assertEqual(len(label["claims"]), 2)
            entity, neighbor, year, *facts = ROWS[i]
            order = (0, 1) if i % 2 == 0 else (1, 0)
            for k, ref, claim in zip(order, row["required"], label["claims"]):
                self.assertEqual(ref, {key: claim[key] for key in ("session", "turn")})
                session = row["history"][ref["session"]]
                content = session["turns"][ref["turn"]]["content"]
                missing = not supported and k == i % 2
                self.assertEqual(claim["value"], None if missing else facts[k][2])
                e = neighbor if missing and c == "wrong_subject" else entity
                y = year - 1 if missing and c in ("wrong_year", "wrong_year_matching_report") else year
                self.assertIn(facts[k][1].format(e=e, y=y, v=facts[k][2]), content)
                if missing and c == "wrong_year_matching_report":
                    self.assertIn(f"Report filed in {year}.", content)
                    self.assertTrue(session["capturedAt"].startswith(str(year)))
                if supported:
                    self.assertIn(facts[k][2], row["expected"])
        for i in range(8):
            base = groups[i, "direct"]
            reverse = groups[i, "reversed"]
            self.assertEqual(base["question"], reverse["question"])
            self.assertEqual(base["expected"], reverse["expected"])
            direct_claims = [base["history"][r["session"]]["turns"][r["turn"]]["content"]
                             for r in base["required"]]
            reverse_claims = [reverse["history"][r["session"]]["turns"][r["turn"]]["content"]
                              for r in reverse["required"]]
            self.assertEqual(direct_claims, reverse_claims)
            self.assertEqual(base["required"][0]["session"], reverse["required"][1]["session"])

    def test_cli(self):
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "labels.json"
            output = subprocess.check_output([sys.executable, str(Path(__file__).with_name("date_bank.py")),
                                              "--seed", "61001", "--labels", str(path)])
            bank, labels = generate(61001)
            self.assertEqual(json.loads(output), bank)
            self.assertEqual(json.loads(path.read_text(encoding="utf-8")), labels)


if __name__ == "__main__":
    unittest.main()
