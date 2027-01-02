"""Resolve identity evidence from signed relations and their dated context."""
from collections import defaultdict
from datetime import datetime, timezone
import re

from scope_parser import parse_scopes
from typed_paths import _classes, read_typed

_NAME = re.compile(r"\b[A-Z][\w-]*\b")
_IGNORE = set("the for correction reinstatement update note earlier later however previously "
              "what who when where which why how give list name identify provide tell".split())
_GRAMMAR = set("is are was were also known called as and or the a an may might could "
               "not no longer different same refers refer to of from in on at has had "
               "would should alias identity withdrawn retracted revoked mistaken unconfirmed".split())
_IDENTITY = re.compile(r"\b(?:alias|identity|identical|same|different|known as|called|"
                       r"another name|alternate name|names for|name for|equivalent)\b", re.I)
_NEGATIVE = re.compile(r"\b(?:not|never|different|withdrawn|withdraws|retracted|revoked|"
                       r"false|incorrect|mistaken|denied|denies|cannot|no longer)\b", re.I)
_UNCERTAIN = re.compile(r"\b(?:may|might|could|possibly|perhaps|uncertain|unconfirmed|"
                        r"alleged|allegedly|speculated|rumou?red|if|whether|claim that|"
                        r"reportedly|quoted|supposedly|said|says|according to|believes|believed|claims|claimed)\b", re.I)
_RELATION = re.compile(r"\b(?:known as|called|alias|same|different|another name|alternate name|"
                       r"names for|name for|equivalent|identical)\b", re.I)


def _mentions(text):
    found = []
    for match in _NAME.finditer(text):
        name = match.group()
        if name.casefold() in _IGNORE:
            continue
        tail = re.match(r"\s+([a-z][a-z-]*)\b", text[match.end():])
        kind = tail[1] if tail and tail[1] not in _GRAMMAR else None
        found.append((name, kind, match.start(), match.end()))
    return found


def _date(value):
    try:
        stamp = datetime.fromisoformat(value.replace("Z", "+00:00"))
        if len(value) == 10:
            return stamp.date().isoformat()
        if stamp.tzinfo is not None:
            return stamp.astimezone(timezone.utc).date().isoformat()
    except (AttributeError, TypeError, ValueError):
        pass
    return None


def _relation(text):
    """Return a pair and sign only for explicit identity-bearing text.

    A quotation or conditional cannot establish identity. Negative and uncertain
    clauses also invalidate a positive assertion in the same record.
    """
    if not _IDENTITY.search(text):
        return None
    mentions = _mentions(text)
    unique = {}
    for mention in mentions:
        unique.setdefault(mention[0].casefold(), mention)
    if len(unique) != 2:
        return None
    a, b = unique.values()
    if not _RELATION.search(text):
        return None
    # Reported claims and quoted assertions are insufficient to establish identity.
    quoted = bool(re.search(r'["“”]|(?:^|\s)\x27[^\x27]+\x27(?:\s|[.,;]|$)', text))
    sign = ("negative" if _NEGATIVE.search(text) else
            "uncertain" if _UNCERTAIN.search(text) or quoted else "positive")
    return a[:2], b[:2], sign


def read_relation_state(question, lines):
    """Build a dated identity view, then bind facts against its surviving edges."""
    requested = dict(_classes(question))
    events = defaultdict(list)
    shadow = [dict(line) for line in lines]
    for i, line in enumerate(lines):
        rel = _relation(line["text"])
        if rel is None:
            continue
        a, b, sign = rel
        pair = tuple(sorted((a[0].casefold(), b[0].casefold())))
        events[pair].append((_date(line.get("date")), sign, i, a, b))
        shadow[i]["text"] = "The directory was updated."
    for pair, history in events.items():
        if pair[0] == pair[1] or any(date is None for date, *_ in history):
            continue
        latest = max(date for date, *_ in history)
        recent = [entry for entry in history if entry[0] == latest]
        if {entry[1] for entry in recent} != {"positive"}:
            continue
        _, _, index, a, b = min(recent, key=lambda entry: entry[2])
        # Names are looked up independently because pair order may differ.
        ca = a[1] or requested.get(a[0].casefold()) or b[1] or "entity"
        cb = b[1] or requested.get(b[0].casefold()) or a[1] or "entity"
        shadow[index]["text"] = f"The {a[0]} {ca} is also known as the {b[0]} {cb}."
    return read_typed(question, shadow, parser=parse_scopes)
