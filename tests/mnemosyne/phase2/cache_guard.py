"""Deterministic, conservative checks for literal cached claim proposals."""
import re

from open_frames import _frame, _matches, _open_atoms
from polarity import _proposition
from request_frames import split_requests


def _text(value):
    return " ".join(value.casefold().split()).strip().rstrip(".!?")


def _valid(items):
    return (isinstance(items, list) and 1 <= len(items) <= 2
            and all(isinstance(item, str) and _text(item) for item in items))


def _literal(claim, source):
    return bool(re.search(r"(?<!\w)" + re.escape(_text(claim)) + r"(?!\w)",
                          _text(source)))


def permit(question, lines, claims, secondary):
    """Check primary claims against source text and explicit request boundaries.

    Secondary proposals must be well formed, but disagreement alone does not
    veto independently supported primary claims. This is a lexical guard.
    """
    if (not isinstance(question, str) or not isinstance(lines, list)
            or not _valid(claims) or not _valid(secondary)
            or any(not isinstance(line, dict) or not isinstance(line.get("text"), str)
                   for line in lines)):
        return False
    props = [_proposition(claim) for claim in claims]
    if any(prop is None or not prop[0] for prop in props):
        return False
    if len({prop[0] for prop in props}) != len(props):
        return False
    atoms, _ = _open_atoms(lines)
    for claim, prop in zip(claims, props):
        if not any(_literal(claim, line["text"]) for line in lines):
            return False
        if any((other := _proposition(atom["text"])) is not None
               and other[0] == prop[0] and other[1] != prop[1] for atom in atoms):
            return False
        # A quoted positive fragment inside a negative sentence is not support.
        if not any(_literal(claim, atom["text"]) and
                   (other := _proposition(atom["text"])) is not None and
                   other[1] == prop[1] for atom in atoms):
            return False
    parts = split_requests(question)
    if len(parts) > len(claims):
        return False
    if len(parts) == 2:
        matches = [[_matches(_frame(part), claim) for claim in claims] for part in parts]
        if not any(matches[0][a] and matches[1][b]
                   for a in range(len(claims)) for b in range(len(claims)) if a != b):
            return False
    return True
