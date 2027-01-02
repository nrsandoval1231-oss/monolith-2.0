import json
import subprocess
import sys
import tempfile
import unittest
from collections import Counter
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from binding_cases import ROWS, generate


class BindingCasesTests(unittest.TestCase):
    def test_coverage_and_reproducibility(self):
        bank, labels = generate(57521)
        self.assertEqual((bank, labels), generate(57521))
        self.assertNotEqual(bank, generate(57522)[0])
        self.assertEqual(len(bank), 16)
        self.assertEqual(len({case['id'] for case in bank}), 16)
        self.assertEqual(Counter(case['category'] for case in bank),
                         Counter({'binding_' + row[0]: 4 for row in ROWS}))
        self.assertEqual(sum(case['expected'] is None for case in bank), 4)
        roles = Counter()
        corrections = 0
        directions = set()
        for case, label in zip(bank, labels):
            self.assertEqual(case['id'], label['id'])
            self.assertEqual(case['question'].count('?'), 2)
            self.assertTrue(all(len(session['turns']) == 1 for session in case['history']))
            subject = next(row[1] for row in ROWS if row[1] in case['question'])
            self.assertEqual(case['question'].count(subject), 2)
            self.assertEqual(len(label['claims']), 2)
            directions.add(case['required'][0]['session'] < case['required'][1]['session'])
            for claim, ref in zip(label['claims'], case['required']):
                self.assertEqual(ref, {k: claim[k] for k in ('session', 'turn')})
                turn = case['history'][ref['session']]['turns'][ref['turn']]
                roles[turn['role']] += 1
                corrections += turn['content'].startswith('Correction')
                if claim['value'] is None:
                    self.assertIn('does not answer', turn['content'])
                    self.assertIsNone(case['expected'])
                else:
                    self.assertIn(claim['value'], turn['content'])
                    if case['expected'] is not None:
                        self.assertIn(claim['value'], case['expected'])
        self.assertEqual(roles, Counter(user=16, assistant=16))
        self.assertEqual(corrections, 4)
        self.assertEqual(directions, {True, False})

    def test_cli_separates_labels(self):
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / 'labels.json'
            output = subprocess.check_output([
                sys.executable, str(Path(__file__).with_name('binding_cases.py')),
                '--seed', '57521', '--labels', str(path)])
            bank, labels = generate(57521)
            self.assertEqual(json.loads(output), bank)
            self.assertEqual(json.loads(path.read_text(encoding='utf-8')), labels)


if __name__ == '__main__':
    unittest.main()
