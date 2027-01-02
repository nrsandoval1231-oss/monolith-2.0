import json
import subprocess
import sys
import tempfile
import unittest
from collections import Counter
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from provenance_cases import ALTERNATIVES, ROLE_GROUPS, ROWS, generate


class ProvenanceCasesTests(unittest.TestCase):
    def test_coverage_and_determinism(self):
        bank, labels = generate(48291)
        self.assertEqual((bank, labels), generate(48291))
        self.assertNotEqual(bank, generate(48292)[0])
        self.assertEqual(len(bank), 24)
        self.assertEqual(len({case["id"] for case in bank}), 24)
        self.assertEqual(Counter(case["category"] for case in bank),
                         Counter({"provenance_" + d: 6 for d in
                                  ("archives", "gardens", "theaters", "shipping")}))
        self.assertEqual(sum(case["expected"] is None for case in bank), 4)
        groups, unknown_groups, directions = Counter(), Counter(), set()
        corrections = 0
        for case, label in zip(bank, labels):
            self.assertEqual(case["id"], label["id"])
            self.assertEqual(case["question"].count("?"), 2)
            self.assertTrue(all(len(s["turns"]) == 1 for s in case["history"]))
            self.assertEqual(len(label["claims"]), 2)
            self.assertEqual(len(case["required"]), 2)
            turns = []
            for claim, ref in zip(label["claims"], case["required"]):
                self.assertEqual(ref, {k: claim[k] for k in ("session", "turn")})
                turn = case["history"][ref["session"]]["turns"][ref["turn"]]
                turns.append(turn)
                corrections += turn["content"].startswith("Correction")
                if claim["value"] is None:
                    self.assertIn("does not answer", turn["content"])
                    self.assertIsNone(case["expected"])
                else:
                    self.assertIn(claim["value"], turn["content"])
                    if case["expected"] is not None:
                        self.assertIn(claim["value"], case["expected"])
            group = tuple(t["role"] for t in turns)
            groups[group] += 1
            if case["expected"] is None:
                unknown_groups[group] += 1
            directions.add(case["required"][0]["session"] < case["required"][1]["session"])
            subject = next(row[1] for row in ROWS if row[1] in case["question"])
            self.assertEqual(case["question"].count(subject), 2)
            neighbor = next(row[2] for row in ROWS if row[1] == subject)
            self.assertTrue(any(neighbor in s["turns"][0]["content"] for s in case["history"]))
        self.assertEqual(groups, Counter({g: 6 for g in ROLE_GROUPS}))
        self.assertEqual(unknown_groups, Counter({g: 1 for g in ROLE_GROUPS}))
        self.assertEqual(directions, {True, False})
        self.assertGreater(corrections, 0)
        self.assertEqual(len(ALTERNATIVES), len(ROWS))

    def test_cli_separates_labels(self):
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "labels.json"
            output = subprocess.check_output([
                sys.executable, str(Path(__file__).with_name("provenance_cases.py")),
                "--seed", "48291", "--labels", str(path)])
            bank, labels = generate(48291)
            self.assertEqual(json.loads(output), bank)
            self.assertEqual(json.loads(path.read_text(encoding="utf-8")), labels)


if __name__ == "__main__":
    unittest.main()
