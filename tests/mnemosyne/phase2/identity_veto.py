"""Independently verify the identity declarations cited by the typed reader."""
from datetime import datetime
import re

from scope_parser import parse_scopes
from typed_paths import _DECL, _POSITIVE, read_typed


_ADVERSE = re.compile(
    r"\b(?:not|never|different|distinct|unrelated|withdrawn|retracted|revoked|"
    r"invalid|incorrect|mistaken|false|denied|denies|disputed|uncertain|"
    r"might|perhaps|possibly|alleged|speculated)\b", re.I)


def _date(line):
    """Return the recorded date when it is an unambiguous ISO timestamp."""
    value = line.get("date", "")
    try:
        return datetime.fromisoformat(value[:10]).date()
    except (ValueError, TypeError):
        return None


def _pair(text):
    match = _DECL.fullmatch(text)
    if not match:
        return None
    a, ca, relation, b, cb = match.groups()
    if relation not in _POSITIVE or ca != cb:
        return None
    return frozenset((a.casefold(), b.casefold()))


def _valid_declaration(index, lines):
    """Reject relevant adverse statements unless a dated declaration supersedes them."""
    pair = _pair(lines[index]["text"])
    if not pair or len(pair) != 2:
        return True
    positive_date = _date(lines[index])
    for line in lines:
        text = line["text"]
        words = set(re.findall(r"\b[A-Za-z][\w-]*\b", text.casefold()))
        if pair <= words and _ADVERSE.search(text):
            adverse_date = _date(line)
            if positive_date is None or adverse_date is None or positive_date <= adverse_date:
                return False
    return True


def read_veto(question, lines):
    """Check each cited identity link before releasing the proposed answer."""
    result = read_typed(question, lines, parser=parse_scopes)
    if not result.get("answer"):
        return result
    cited = result.get("evidence", [])
    if any(not _valid_declaration(i, lines) for i in cited):
        return {"answer": None, "evidence": [], "tokens": result["tokens"],
                "countTrace": result["countTrace"]}
    return result
