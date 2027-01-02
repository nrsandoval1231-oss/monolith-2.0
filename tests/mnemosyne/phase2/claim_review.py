"""Independent lexical pair diagnostic. Not semantic scoring or a promotion gate."""
import argparse
import json
import re
from pathlib import Path

from claim_audit import cited_coordinates, coordinate, coordinates, indexed


def matches(answer, value):
    return list(re.finditer(r'(?<!\w)' + re.escape(value) + r'(?!\w)', answer, re.IGNORECASE))


def counts():
    return dict(cases=0, invalid=0, failures=0, in_order=0, reversed=0, partial=0,
                neither=0, unexpected_null=0, both_cited=0, abstained=0, answered=0)


def review(bank, labels, rows):
    cases, gold, predictions = (indexed(x, n) for x, n in
                                ((bank, 'bank'), (labels, 'labels'), (rows, 'rows')))
    if cases.keys() != gold.keys() or cases.keys() != predictions.keys():
        raise ValueError('bank, labels and rows must have identical ids')
    groups = {'fully_answerable': counts(), 'unknown': counts()}
    for key, case in cases.items():
        claims = gold[key]['claims']
        required = coordinates(case['required'])
        if coordinates(claims) != required:
            raise ValueError(f'label coordinates differ for {key}')
        values = [c['value'] for c in claims]
        if any(v is not None and (not isinstance(v, str) or not v.strip()) for v in values):
            raise ValueError(f'invalid value for {key}')
        if len(claims) != 2:
            raise ValueError("Expected exactly two claims")
        known = all(v is not None for v in values)
        group = groups['fully_answerable' if known else 'unknown']
        group['cases'] += 1
        row = predictions[key]
        answer, abstained = row['answer'], row['abstained']
        cited = cited_coordinates(row['coveredRequired']['complete'])
        invalid = (row.get('invalid') is True or type(abstained) is not bool or
                   (answer is not None and not isinstance(answer, str)) or
                   abstained != (answer is None))
        if invalid:
            group['invalid'] += 1
            group['failures'] += 1
            continue
        group['abstained' if abstained else 'answered'] += 1
        text = answer or ''
        # A label containing the literal word null can legitimately request it.
        unexpected_null = (not any(v is not None and v.lower() == 'null' for v in values)
                           and bool(matches(text, 'null')))
        group['unexpected_null'] += int(unexpected_null)
        if not known:
            if not abstained:
                group['failures'] += 1
            continue
        first, second = (matches(text, value) for value in values)
        forward = any(a.end() <= b.start() for a in first for b in second)
        reverse = any(b.end() <= a.start() for a in first for b in second)
        if forward:
            group['in_order'] += 1
        elif reverse:
            group['reversed'] += 1
        elif first or second:
            group['partial'] += 1
        else:
            group['neither'] += 1
        fully_cited = all(coordinate(c) in cited for c in claims)
        group['both_cited'] += int(fully_cited)
        if not forward or not fully_cited or unexpected_null:
            group['failures'] += 1
    return {'scope': 'lexical diagnostic only; no semantic scoring or promotion', **groups}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    for name in ('bank', 'labels', 'rows'):
        parser.add_argument(name, type=Path)
    args = parser.parse_args()
    bank, labels = (json.loads(p.read_text(encoding='utf-8')) for p in (args.bank, args.labels))
    rows = [json.loads(line) for line in args.rows.read_text(encoding='utf-8').splitlines() if line.strip()]
    print(json.dumps(review(bank, labels, rows), indent=2, sort_keys=True))


if __name__ == '__main__':
    main()
