import unittest

from claim_review import review


def fixture(values, answers):
    bank, labels, rows = [], [], []
    for i, (pair, answer) in enumerate(zip(values, answers)):
        key = str(i)
        turns = [dict(session=0, turn=1), dict(session=0, turn=2)]
        bank.append(dict(id=key, required=turns))
        labels.append(dict(id=key, claims=[dict(**t, value=v) for t, v in zip(turns, pair)]))
        rows.append(dict(id=key, answer=answer, abstained=answer is None,
                         coveredRequired=dict(complete=['0:1', '0:2'])))
    return bank, labels, rows


class ClaimReviewTests(unittest.TestCase):
    def test_pair_order_and_citations(self):
        inputs = fixture([['red', 'blue']] * 5,
                         ['red blue', 'blue red', 'redwood blue', 'green', 'red blue null'])
        inputs[2][0]['coveredRequired']['complete'] = ['0:1']
        group = review(*inputs)['fully_answerable']
        self.assertEqual((group['in_order'], group['reversed'], group['partial'], group['neither']),
                         (2, 1, 1, 1))
        self.assertEqual(group['both_cited'], 4)
        self.assertEqual(group['unexpected_null'], 1)
        self.assertEqual(group['failures'], 5)

    def test_unknown_invalid_and_literal_target(self):
        inputs = fixture([[None, 'x'], [None, None], ['null', 'x'], ['a', 'b']],
                         [None, 'null', 'null x', 'a b'])
        inputs[2][3]['invalid'] = True
        result = review(*inputs)
        self.assertEqual(result['unknown']['abstained'], 1)
        self.assertEqual(result['unknown']['unexpected_null'], 1)
        self.assertEqual(result['fully_answerable']['unexpected_null'], 0)
        self.assertEqual(result['fully_answerable']['in_order'], 1)
        self.assertEqual(result['fully_answerable']['invalid'], 1)
        self.assertEqual(result['fully_answerable']['failures'], 1)

    def test_distinct_occurrences_and_alignment(self):
        inputs = fixture([['red', 'red'], ['red', 'red']], ['red', 'red red'])
        group = review(*inputs)['fully_answerable']
        self.assertEqual((group['partial'], group['in_order']), (1, 1))
        inputs[1][0]['claims'][1]['turn'] = 1
        with self.assertRaises(ValueError):
            review(*inputs)


if __name__ == '__main__':
    unittest.main()
