"""Resolve references to identity claims before applying the frozen discourse reader."""
from collections import defaultdict
import re

from discourse_reader import _day, _events, read_discourse

_SPLIT = re.compile(r"(?<=[.!?;])\s+")
_REF = re.compile(
    r"\b(?:this|that|the (?:earlier|prior|previous|above|same)|its)\s+"
    r"(?:identity|identification|link|claim|assertion|statement|equivalence|alias)\b", re.I)
_ADVERSE = re.compile(
    r"\b(?:only if|if|unless|conditional|contingent|depends|dependent|unconfirmed|"
    r"unverified|uncertain|hypothetical|tentative|false|incorrect|denied|withdrawn|"
    r"retracted|revoked|not established|not confirmed|not verified)\b", re.I)
_IMPLICIT = re.compile(
    r"\b(?:this|that|it)\s+(?:holds|is true|is valid|is established|is confirmed)\s+"
    r"(?:only if|if|unless|only when)\b", re.I)


def _negative(left, right):
    a, ca = left
    b, cb = right
    return f"The {a} {ca} is not known as the {b} {cb}."


def read_reference(question, lines):
    """Attach explicit references to identity assertions, preserving source positions.

    A separate reference with no unique antecedent invalidates the possible
    preceding links. Unqualified later named assertions can establish them again.
    """
    events = defaultdict(list)
    references = []
    shadow = [dict(line) for line in lines]
    for index, line in enumerate(lines):
        clauses = _SPLIT.split(line["text"])
        local = []
        for clause in clauses:
            found = _events(clause)
            local.extend(found)
            if not found and ((_REF.search(clause) and _ADVERSE.search(clause))
                              or _IMPLICIT.search(clause)):
                references.append((_day(line.get("date")), index, tuple(local)))
        if local:
            shadow[index]["text"] = "The directory was updated."
            for left, right, sign in local:
                key = tuple(sorted((left[0].casefold(), right[0].casefold())))
                events[key].append((_day(line.get("date")), index, left, right, sign))

    blocked = set()
    for day, index, local in references:
        local_keys = {tuple(sorted((a[0].casefold(), b[0].casefold())))
                      for a, b, _ in local}
        possible = []
        for key, records in events.items():
            if local_keys and key not in local_keys:
                continue
            before = [r for r in records if day is None or r[0] is None or r[0] <= day]
            if before:
                possible.append((key, before[-1]))
        for key, record in possible:
            _, _, left, right, _ = record
            if day is None:
                blocked.add(key)
            else:
                events[key].append((day, index, left, right, "negative"))
                shadow[index]["text"] = _negative(left, right)

    for key, records in events.items():
        if key in blocked or key[0] == key[1] or any(r[0] is None for r in records):
            continue
        latest = max(r[0] for r in records)
        current = [r for r in records if r[0] == latest]
        if {r[4] for r in current} != {"positive"}:
            # Supply a dated negative edge so an older assertion cannot leak.
            _, index, left, right, _ = current[0]
            shadow[index]["text"] = _negative(left, right)
            continue
        _, index, left, right, _ = min(current, key=lambda r: r[1])
        a, ca = left
        b, cb = right
        if ca == cb:
            shadow[index]["text"] = f"The {a} {ca} is also known as the {b} {cb}."
    return read_discourse(question, shadow)