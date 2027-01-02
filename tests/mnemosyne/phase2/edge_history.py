"""Build a dated identity edge view using clause-level evidence."""
from collections import defaultdict
from datetime import datetime, timezone
import re

from scope_parser import parse_scopes
from typed_paths import _classes, read_typed

_NAME = re.compile(r"\b[A-Z][\w-]*\b")
_SKIP = set("the for correction reinstatement update note earlier later however previously "
            "this that it its they what who when where which why how give list name identify "
            "provide tell if an a no not but".split())
_GRAMMAR = set("is are was were also known called as and or the a an may might could "
               "not no longer different same refers refer to of from in on at has had "
               "would should alias identity withdrawn retracted revoked mistaken".split())
_CUE = re.compile(r"\b(?:known as|called|alias|identity|same|different|equivalent|"
                  r"names for|name for|reinstated|withdrawn|retracted|revoked)\b", re.I)
_DENY = re.compile(r"\b(?:not|never|different|withdrawn|retracted|revoked|false|incorrect|"
                   r"denied|denies|no longer|cannot|isn't|wasn't)\b", re.I)
_UNCERTAIN = re.compile(r"\b(?:if|whether|might|may|could|perhaps|possibly|unconfirmed|"
                        r"uncertain|alleged|allegedly|speculated|rumou?red|said|says|"
                        r"claims|claimed|according to|reported|believes)\b|[“”\"]", re.I)
_SCOPE_REJECT = re.compile(r"\b(?:this|that|the earlier|the prior|the)\s+"
                           r"(?:identity|alias|assertion|claim|link|statement)\b"
                           r".*\b(?:false|incorrect|withdrawn|retracted|revoked|denied)\b", re.I)
_RESTORE_NOTE = re.compile(r"\b(?:withdrawal|retraction|denial)\s+(?:was|is)\s+"
                           r"(?:mistaken|incorrect|in error)\b", re.I)
_SPLIT = re.compile(r"(?<=[.!?;])\s+")


def _day(value):
    try:
        dt = datetime.fromisoformat(value.replace("Z", "+00:00"))
        if len(value) == 10:
            return dt.date().isoformat()
        if dt.tzinfo is not None:
            return dt.astimezone(timezone.utc).date().isoformat()
    except (ValueError, TypeError, AttributeError):
        pass
    return None


def _entities(clause):
    found = {}
    for match in _NAME.finditer(clause):
        name = match.group()
        if name.casefold() in _SKIP:
            continue
        tail = re.match(r"\s+([a-z][a-z-]*)\b", clause[match.end():])
        kind = tail[1] if tail and tail[1] not in _GRAMMAR else None
        found.setdefault(name.casefold(), (name, kind))
    return list(found.values())


def _classify(text):
    """Associate a relation and its qualifications with named entities in a record."""
    pairs = []
    for clause in _SPLIT.split(text):
        names = _entities(clause)
        if _CUE.search(clause) and len(names) == 2:
            sign = ("uncertain" if _UNCERTAIN.search(clause) else
                    "negative" if _DENY.search(clause) else "positive")
            pairs.append((names[0], names[1], sign))
        elif pairs and _SCOPE_REJECT.search(clause):
            # An unqualified retraction in the same record applies to its assertion.
            pairs = [(a, b, "negative") for a, b, _ in pairs]
        elif pairs and _RESTORE_NOTE.search(clause):
            # A mistaken withdrawal qualifies the prior assertion without revoking it.
            continue
    return pairs


def read_edges(question, lines):
    """Resolve latest signed edges before assigning facts to requested roles."""
    requested = dict(_classes(question))
    events = defaultdict(list)
    shadow = [dict(line) for line in lines]
    for index, line in enumerate(lines):
        entries = _classify(line["text"])
        if not entries:
            continue
        shadow[index]["text"] = "The directory was updated."
        for left, right, sign in entries:
            key = tuple(sorted((left[0].casefold(), right[0].casefold())))
            events[key].append((_day(line.get("date")), sign, index, left, right))
    for key, history in events.items():
        if key[0] == key[1] or any(day is None for day, *_ in history):
            continue
        day = max(row[0] for row in history)
        latest = [row for row in history if row[0] == day]
        if {row[1] for row in latest} != {"positive"}:
            continue
        _, _, index, left, right = min(latest, key=lambda row: row[2])
        a, ca = left
        b, cb = right
        ca = ca or requested.get(a.casefold()) or cb or "entity"
        cb = cb or requested.get(b.casefold()) or ca or "entity"
        shadow[index]["text"] = f"The {a} {ca} is also known as the {b} {cb}."
    return read_typed(question, shadow, parser=parse_scopes)
