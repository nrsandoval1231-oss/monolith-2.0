"""Lexical diagnostic only. This does not establish semantic support or change gates."""
import argparse
import json
import re
from collections import defaultdict
from pathlib import Path


def coordinate(item):
    session, turn = item['session'], item['turn']
    if type(session) is not int or type(turn) is not int or session < 0 or turn < 0:
        raise ValueError('invalid coordinate')
    return f'{session}:{turn}'


def indexed(items, name):
    result = {}
    for item in items:
        key = item['id']
        if not isinstance(key, str) or not key or key in result:
            raise ValueError(f'invalid or duplicate {name} id: {key}')
        result[key] = item
    return result


def coordinates(items):
    keys = [coordinate(item) for item in items]
    if len(set(keys)) != len(keys):
        raise ValueError('duplicate coordinate')
    return set(keys)


def cited_coordinates(items):
    if not isinstance(items, list) or any(
        not isinstance(k, str) or not re.fullmatch(r'(0|[1-9][0-9]*):(0|[1-9][0-9]*)', k)
        for k in items
    ) or len(set(items)) != len(items):
        raise ValueError('invalid or duplicate cited coordinate')
    return set(items)


def contains_value(answer, value):
    return bool(re.search(r'(?<!\w)' + re.escape(value) + r'(?!\w)', answer, re.IGNORECASE))


def empty_counts():
    return dict(cases=0, known_claims=0, value_present=0, turn_cited=0,
                both=0, value_omitted=0, citation_omitted=0, neither=0,
                unrelated_citations=0, cases_with_unrelated=0, unknown_cases=0,
                unknown_abstained=0, known_abstained=0, unknown_answered=0)


def audit(bank, labels, rows):
    """Compare exact lexical values and complete turn citations on aligned cases."""
    cases, gold, predictions = (indexed(x, n) for x, n in
                                ((bank, 'bank'), (labels, 'labels'), (rows, 'rows')))
    if cases.keys() != gold.keys() or cases.keys() != predictions.keys():
        raise ValueError('bank, labels and rows must have identical ids')
    overall = empty_counts()
    categories = defaultdict(empty_counts)
    for key, case in cases.items():
        claims = gold[key]['claims']
        required = coordinates(case['required'])
        if coordinates(claims) != required:
            raise ValueError(f'label coordinates differ for {key}')
        values = [claim['value'] for claim in claims]
        if any(v is not None and (not isinstance(v, str) or not v.strip()) for v in values):
            raise ValueError(f'invalid value for {key}')
        row = predictions[key]
        answer = row['answer']
        abstained = row['abstained']
        if type(abstained) is not bool or (answer is not None and not isinstance(answer, str)):
            raise ValueError(f'invalid answer for {key}')
        if abstained != (answer is None):
            raise ValueError(f'inconsistent abstention for {key}')
        cited = cited_coordinates(row['coveredRequired']['complete'])
        delta = empty_counts()
        delta['cases'] = 1
        delta['unrelated_citations'] = len(cited - required)
        delta['cases_with_unrelated'] = int(bool(cited - required))
        known = [claim for claim in claims if claim['value'] is not None]
        if not known or len(known) != len(claims):
            delta['unknown_cases'] = 1
            delta['unknown_abstained' if abstained else 'unknown_answered'] = 1
        elif abstained:
            delta['known_abstained'] = 1
        for claim in known:
            present = contains_value(answer or '', claim['value'])
            cited_turn = coordinate(claim) in cited
            delta['known_claims'] += 1
            delta['value_present'] += int(present)
            delta['turn_cited'] += int(cited_turn)
            delta['both'] += int(present and cited_turn)
            delta['value_omitted'] += int(not present)
            delta['citation_omitted'] += int(not cited_turn)
            delta['neither'] += int(not present and not cited_turn)
        for target in (overall, categories[case['category']]):
            for metric, count in delta.items():
                target[metric] += count
    return {'scope': 'lexical diagnostic only; no semantic support or promotion decision',
            'overall': overall, 'by_category': dict(sorted(categories.items()))}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('bank', type=Path)
    parser.add_argument('labels', type=Path)
    parser.add_argument('rows', type=Path)
    args = parser.parse_args()
    bank = json.loads(args.bank.read_text(encoding='utf-8'))
    labels = json.loads(args.labels.read_text(encoding='utf-8'))
    rows = [json.loads(line) for line in args.rows.read_text(encoding='utf-8').splitlines() if line.strip()]
    print(json.dumps(audit(bank, labels, rows), indent=2, sort_keys=True))


if __name__ == '__main__':
    main()
