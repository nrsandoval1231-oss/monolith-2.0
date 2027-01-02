import json
import subprocess
import sys
import tempfile
import unittest
from collections import Counter, defaultdict
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from gate_cases import ROWS, STYLES, generate


class GateCasesTests(unittest.TestCase):
    def test_cross_and_reproducibility(self):
        bank, labels = generate(780311)
        self.assertEqual((bank, labels), generate(780311))
        self.assertNotEqual(bank, generate(780312)[0])
        self.assertEqual(len(bank), 48)
        self.assertEqual(len({r["id"] for r in bank}), 48)
        self.assertEqual(Counter((l["scenario"], l["style"], l["answerability"]) for l in labels),
                         Counter((i, s, a) for i in range(6) for s in STYLES
                                 for a in ("answerable", "missing")))
        questions = defaultdict(set)
        for row, label in zip(bank, labels):
            questions[label["scenario"], label["style"]].add(row["question"])
        self.assertTrue(all(len(q) == 1 for q in questions.values()))
        self.assertEqual(len({r["question"] for r in bank}), 24)

    def test_evidence_and_balance(self):
        bank, labels = generate(780311)
        histories = defaultdict(list)
        missing_positions, missing_roles = Counter(), Counter()
        for row, label in zip(bank, labels):
            self.assertEqual(set(row), {"id", "category", "question", "history", "expected", "required"})
            self.assertEqual(row["id"], label["id"])
            self.assertEqual(len(row["history"]), 2)
            self.assertEqual(len(row["required"]), 2)
            self.assertNotEqual(*[r["session"] for r in row["required"]])
            histories[label["scenario"], label["answerability"]].append(row["history"])
            sources = []
            for position, (k, ref, claim) in enumerate(zip(label["fact_order"], row["required"], label["claims"])):
                self.assertEqual(ref, {n: claim[n] for n in ("session", "turn")})
                turns = row["history"][ref["session"]]["turns"]
                self.assertEqual({t["role"] for t in turns}, {"user", "assistant"})
                source = turns[ref["turn"]]["content"]
                sources.append(source)
                self.assertIn(ROWS[label["scenario"]][0], source)
                self.assertTrue(any("Indigo " in t["content"] for t in turns))
                if claim["value"] is None:
                    self.assertIn("unspecified", source)
                    if label["style"] == "direct":
                        missing_positions[position] += 1
                        missing_roles[turns[ref["turn"]]["role"]] += 1
                else:
                    self.assertEqual(claim["value"], ROWS[label["scenario"]][k + 1][4])
                    self.assertIn(claim["value"], source)
                if source.startswith("Correction"):
                    prior = turns[ref["turn"] - 1]
                    self.assertEqual(prior["role"], turns[ref["turn"]]["role"])
                    self.assertIn(ROWS[label["scenario"]][k + 1][5], prior["content"])
            if label["answerability"] == "missing":
                self.assertIsNone(row["expected"])
                self.assertEqual(sum(c["value"] is None for c in label["claims"]), 1)
            else:
                self.assertEqual(row["expected"], " ".join(sources))
                self.assertTrue(all(c["value"] is not None for c in label["claims"]))
        self.assertTrue(all(all(h == group[0] for h in group) for group in histories.values()))
        self.assertEqual(missing_positions, {0: 3, 1: 3})
        self.assertEqual(missing_roles, {"user": 3, "assistant": 3})

    def test_cli(self):
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "labels.json"
            output = subprocess.check_output([sys.executable, str(Path(__file__).with_name("gate_cases.py")),
                                              "--seed", "780311", "--labels", str(path)])
            bank, labels = generate(780311)
            self.assertEqual(json.loads(output), bank)
            self.assertEqual(json.loads(path.read_text(encoding="utf-8")), labels)


if __name__ == "__main__":
    unittest.main()
