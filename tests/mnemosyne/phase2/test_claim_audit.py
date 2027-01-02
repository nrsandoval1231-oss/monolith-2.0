import unittest

from claim_audit import audit, contains_value


class ClaimAuditTests(unittest.TestCase):
    def setUp(self):
        self.bank = [
            dict(id='a', category='multi', required=[dict(session=0, turn=1), dict(session=1, turn=2)]),
            dict(id='b', category='unknown', required=[]),
        ]
        self.labels = [
            dict(id='a', claims=[dict(value='red', session=0, turn=1),
                                 dict(value='blue', session=1, turn=2)]),
            dict(id='b', claims=[]),
        ]
        self.rows = [
            dict(id='a', answer='Redwood and BLUE', abstained=False,
                 coveredRequired=dict(complete=['0:1', '2:3'])),
            dict(id='b', answer=None, abstained=True, coveredRequired=dict(complete=[])),
        ]

    def test_lexical_counts_and_categories(self):
        result = audit(self.bank, self.labels, self.rows)
        counts = result['overall']
        self.assertEqual((counts['known_claims'], counts['value_present'], counts['turn_cited'],
                          counts['both'], counts['neither']), (2, 1, 1, 0, 0))
        self.assertEqual(counts['unrelated_citations'], 1)
        self.assertEqual(counts['unknown_abstained'], 1)
        self.assertEqual(result['by_category']['multi']['citation_omitted'], 1)
        self.assertFalse(contains_value('1234', '23'))
        self.assertTrue(contains_value('(23)', '23'))

    def test_alignment_rejects_missing_and_duplicates(self):
        with self.assertRaises(ValueError):
            audit(self.bank, self.labels, self.rows[:1])
        with self.assertRaises(ValueError):
            audit(self.bank, self.labels + self.labels[:1], self.rows)
        self.labels[0]['claims'][1] = self.labels[0]['claims'][0]
        with self.assertRaises(ValueError):
            audit(self.bank, self.labels, self.rows)

    def test_unknown_value_and_duplicate_citation(self):
        self.labels[0]['claims'][0]['value'] = None
        self.assertEqual(audit(self.bank, self.labels, self.rows)['overall']['unknown_answered'], 1)
        self.assertEqual(audit(self.bank, self.labels, self.rows)['overall']['known_claims'], 1)
        self.rows[0]['coveredRequired']['complete'].append('0:1')
        with self.assertRaises(ValueError):
            audit(self.bank, self.labels, self.rows)


if __name__ == '__main__':
    unittest.main()
