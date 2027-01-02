import json
from pathlib import Path
import subprocess
import sys
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parent))
from role_pairs import generate


class RolePairsTests(unittest.TestCase):
    def test_deterministic_complete_bank(self):
        bank = generate(42)
        self.assertEqual(bank, generate(42))
        self.assertNotEqual(bank, generate(43))
        self.assertEqual(len(bank), 48)
        self.assertEqual(len({case['id'] for case in bank}), 48)
        self.assertEqual(len({case['question'] for case in bank}), 24)
        self.assertEqual(len(generate(42, 3)), 6)
        for count in (0, 25):
            with self.assertRaises(ValueError):
                generate(42, count)

    def test_pairs_change_only_evidence_roles_and_id(self):
        bank = generate(19)
        for user, assistant in zip(bank[::2], bank[1::2]):
            self.assertEqual(user['question'], assistant['question'])
            self.assertEqual(user['expected'], assistant['expected'])
            self.assertEqual(user['category'], assistant['category'])
            self.assertEqual(user['required'], assistant['required'])
            refs = {(r['session'], r['turn']) for r in user['required']}
            self.assertEqual(len(refs), 2)
            for s, (left, right) in enumerate(zip(user['history'], assistant['history'])):
                self.assertEqual(left['capturedAt'], right['capturedAt'])
                self.assertEqual(len(left['turns']), len(right['turns']))
                for t, (a, b) in enumerate(zip(left['turns'], right['turns'])):
                    self.assertEqual(a['content'], b['content'])
                    if (s, t) in refs:
                        self.assertEqual((a['role'], b['role']), ('user', 'assistant'))
                    else:
                        self.assertEqual(a, b)

    def test_cli(self):
        script = Path(__file__).with_name('role_pairs.py')
        output = subprocess.check_output([sys.executable, str(script), '--seed', '9', '--count', '4'])
        self.assertEqual(json.loads(output.decode('utf-8')), generate(9, 4))


if __name__ == '__main__':
    unittest.main()
