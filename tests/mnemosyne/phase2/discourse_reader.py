"""Resolve explicit identity assertions in their local discourse context."""
from collections import defaultdict
from datetime import datetime, timezone
import re

from scope_parser import parse_scopes
from typed_paths import _classes, read_typed

_ENTITY = re.compile(r"\b(?:[Tt]he\s+)?([A-Z][\w-]*)\s+([a-z][a-z-]*)\b")
_GRAMMAR = set("is are was were also not might may could the a an and or as known called identity "
               "alias different same of for has had would should never".split())
_REL = re.compile(r"\b(?:known as|called|alias|identity|identification|same|different|distinct|"
                  r"another name|names for|equivalent|goes by|one project)\b", re.I)
_NEG = re.compile(r"\b(?:not|never|different|distinct|false|incorrect|denied|denies|"
                  r"withdrawn|retracted|revoked|cannot|no longer)\b", re.I)
_HYP = re.compile(r"\b(?:if|unless|whether|might|may|could|perhaps|possibly|uncertain|"
                  r"alleged|rumou?red|rumors?|hypothetical|assuming|would|claims|claimed|"
                  r"believes|believed|according to)\b|[“”\"]", re.I)
_RESCIND = re.compile(r"\b(?:this|that|the (?:earlier|prior|previous))\s+"
                      r"(?:claim|identity|link|assertion|statement|identification)\b"
                      r"[^.!?]*\b(?:withdrawn|retracted|revoked|false|incorrect|denied)\b", re.I)
_RESTORE = re.compile(r"\b(?:withdrawal|retraction|denial)\s+(?:was|is)\s+"
                      r"(?:mistaken|incorrect|in error)\b", re.I)


def _day(value):
    try:
        stamp = datetime.fromisoformat(value.replace("Z", "+00:00"))
        if len(value) == 10:
            return stamp.date()
        if stamp.tzinfo is not None:
            return stamp.astimezone(timezone.utc).date()
    except (ValueError, TypeError, AttributeError):
        pass
    return None


def _names(clause):
    result = {}
    for name, kind in _ENTITY.findall(clause):
        if name.casefold() not in _GRAMMAR and kind not in _GRAMMAR:
            result.setdefault(name.casefold(), (name, kind))
    return list(result.values())


def _events(text):
    """Keep qualifications attached to the clause that supplies the identity."""
    found = []
    for clause in re.split(r"(?<=[.!?;])\s+", text):
        names = _names(clause)
        if _REL.search(clause) and len(names) == 2:
            sign = ("uncertain" if _HYP.search(clause) else
                    "negative" if _NEG.search(clause) else "positive")
            found.append((names[0], names[1], sign))
        elif found and _RESCIND.search(clause):
            found = [(a, b, "negative") for a, b, _ in found]
        elif found and _RESTORE.search(clause):
            # The restoration must also make an explicit identity assertion.
            continue
    return found


def read_discourse(question, lines):
    """Resolve the latest explicit identity state, then assign literal facts."""
    requested = dict(_classes(question))
    histories = defaultdict(list)
    shadow = [dict(line) for line in lines]
    unscoped = []
    for index, line in enumerate(lines):
        entries = _events(line["text"])
        if not entries and _RESCIND.search(line["text"]):
            # An unresolved reference to a withdrawn claim cannot license an edge.
            unscoped.append(_day(line.get("date")))
        if entries:
            # Prevent the downstream fact reader from using stale declarations.
            shadow[index]["text"] = "The directory was updated."
        for left, right, sign in entries:
            key = tuple(sorted((left[0].casefold(), right[0].casefold())))
            histories[key].append((_day(line.get("date")), sign, index, left, right))
    for key, records in histories.items():
        if key[0] == key[1] or any(day is None for day, *_ in records):
            continue
        newest = max(record[0] for record in records)
        if any(day is None or day >= newest for day in unscoped):
            continue
        current = [record for record in records if record[0] == newest]
        if {record[1] for record in current} != {"positive"}:
            continue
        _, _, index, left, right = min(current, key=lambda record: record[2])
        a, ca = left
        b, cb = right
        ca = requested.get(a.casefold()) or ca or cb
        cb = requested.get(b.casefold()) or cb or ca
        if ca != cb:
            continue
        shadow[index]["text"] = f"The {a} {ca} is also known as the {b} {cb}."
    return read_typed(question, shadow, parser=parse_scopes)