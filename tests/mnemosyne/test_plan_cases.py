import json
import subprocess
import sys
import tempfile
import unittest
from collections import Counter, defaultdict
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from plan_cases import ROWS, STYLES, generate


class PlanCasesTests(unittest.TestCase):
    def test_full_cross_and_reproducibility(self):
        bank, labels = generate(935022)
        self.assertEqual((bank, labels), generate(935022))
        self.assertNotEqual(bank, generate(935023)[0])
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

    def test_sources_and_balanced_design(self):
        bank, labels = generate(935022)
        histories = defaultdict(list)
        for row, label in zip(bank, labels):
            self.assertEqual(set(row), {"id", "category", "question", "history", "expected", "required"})
            self.assertEqual(row["id"], label["id"])
            self.assertEqual(len(row["history"]), 2)
            self.assertEqual(len(row["required"]), 2)
            self.assertEqual(len(label["claims"]), 2)
            self.assertNotEqual(*[ref["session"] for ref in row["required"]])
            histories[label["scenario"], label["answerability"]].append(row["history"])
            sources = []
            for k, ref, claim in zip(label["fact_order"], row["required"], label["claims"]):
                self.assertEqual(ref, {name: claim[name] for name in ("session", "turn")})
                turns = row["history"][ref["session"]]["turns"]
                self.assertGreater(len(turns), 3)
                self.assertEqual({t["role"] for t in turns}, {"user", "assistant"})
                source = turns[ref["turn"]]["content"]
                sources.append(source)
                if claim["value"] is not None:
                    self.assertIn(claim["value"], source)
                    self.assertEqual(claim["value"], ROWS[label["scenario"]][k + 1][4])
                else:
                    self.assertIn("does not specify", source)
            if label["answerability"] == "missing":
                self.assertIsNone(row["expected"])
                self.assertEqual(sum(c["value"] is None for c in label["claims"]), 1)
            else:
                self.assertEqual(row["expected"], " ".join(sources))
                self.assertTrue(all(c["value"] is not None for c in label["claims"]))
        self.assertTrue(all(all(h == group[0] for h in group) for group in histories.values()))
        sample = [(r, l) for r, l in zip(bank, labels)
                  if l["style"] == "direct" and l["answerability"] == "answerable"]
        self.assertEqual(Counter(l["fact_order"][0] for _, l in sample), {0: 3, 1: 3})
        self.assertEqual(Counter(r["required"][0]["session"] for r, _ in sample), {0: 3, 1: 3})
        roles = Counter(r["history"][ref["session"]]["turns"][ref["turn"]]["role"]
                        for r, _ in sample for ref in r["required"])
        self.assertEqual(roles, {"user": 6, "assistant": 6})
        self.assertEqual(sum(any(t["content"] == "Please correct that earlier entry."
                                 for s in r["history"] for t in s["turns"]) for r, _ in sample), 3)
        missing = [(r, l) for r, l in zip(bank, labels)
                   if l["style"] == "direct" and l["answerability"] == "missing"]
        self.assertEqual(Counter(i for _, l in missing for i, c in enumerate(l["claims"])
                                 if c["value"] is None), {0: 3, 1: 3})
        self.assertEqual(Counter(r["history"][c["session"]]["turns"][c["turn"]]["role"]
                                 for r, l in missing for c in l["claims"] if c["value"] is None),
                         {"user": 3, "assistant": 3})
        for r, l in missing:
            for c in l["claims"]:
                if c["value"] is None:
                    turns = r["history"][c["session"]]["turns"]
                    self.assertFalse(any(t["content"] == "Please correct that earlier entry." for t in turns))

    def test_cli(self):
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "labels.json"
            output = subprocess.check_output([sys.executable, str(Path(__file__).with_name("plan_cases.py")),
                                              "--seed", "935022", "--labels", str(path)])
            bank, labels = generate(935022)
            self.assertEqual(json.loads(output), bank)
            self.assertEqual(json.loads(path.read_text(encoding="utf-8")), labels)


if __name__ == "__main__":
    unittest.main()
