"""Resolve dated explicit identity changes before reading attributed facts."""
from collections import defaultdict
from datetime import datetime, timezone
import re

from scope_parser import parse_scopes
from typed_paths import read_typed

_NP = r"(?:[Tt]he\s+)?([A-Z][\w-]*)\s+([a-z][a-z-]*)"
_POS = re.compile(rf"^\s*(?:Reinstatement:\s*)?{_NP}\s+(?:is also known as|was also known as|is called)\s+{_NP}(?:[.!].*)?\s*$")
_NEG = re.compile(rf"^\s*{_NP}\s+(?:is not known as|is not also known as|is not called|is not|was not)\s+{_NP}[.!]?\s*$")
_COR = re.compile(rf"^\s*Correction:\s*{_NP}\s+and\s+{_NP}\s+are different\s+[a-z-]+[.!].*$", re.I)
_UNCERTAIN = re.compile(r"\b(?:might|may|could|perhaps|possibly|uncertain|unconfirmed)\b", re.I)


def _day(value):
    try:
        stamp = datetime.fromisoformat(value.replace("Z", "+00:00"))
        if len(value) == 10:
            return stamp.date().isoformat()
        if stamp.tzinfo is None:
            return None
        return stamp.astimezone(timezone.utc).date().isoformat()
    except (ValueError, TypeError, AttributeError):
        return None


def _event(text):
    match = _POS.fullmatch(text)
    if match:
        a, ca, b, cb = match.groups()
        return a, ca, b, cb, "positive"
    for pattern in (_NEG, _COR):
        match = pattern.fullmatch(text)
        if match:
            a, ca, b, cb = match.groups()
            return a, ca, b, cb, "negative"
    return None


def read_state(question, lines):
    """Keep only the latest unambiguous dated declaration for each identity pair.

    Normalized declarations preserve the original line index for citations. Facts
    remain literal. Equal-day conflicts and missing dates cannot establish identity.
    """
    events = defaultdict(list)
    shadow = [dict(line) for line in lines]
    for i, line in enumerate(lines):
        event = _event(line["text"])
        if not event:
            continue
        a, ca, b, cb, state = event
        pair = tuple(sorted(((a.casefold(), ca.casefold()), (b.casefold(), cb.casefold()))))
        events[pair].append((_day(line.get("date")), state, i, a, ca, b, cb))
        shadow[i]["text"] = "The directory was updated."
    for pair, rows in events.items():
        if pair[0] == pair[1] or pair[0][1] != pair[1][1]:
            continue
        if any(day is None for day, *_ in rows):
            continue
        latest = max(row[0] for row in rows)
        current = [row for row in rows if row[0] == latest]
        if {row[1] for row in current} != {"positive"}:
            continue
        _, _, i, a, ca, b, cb = min(current, key=lambda row: row[2])
        shadow[i]["text"] = f"The {a} {ca} is also known as the {b} {cb}."
    return read_typed(question, shadow, parser=parse_scopes)
