"""Structural predicate-boundary alternatives for the directed event reader."""
import re

from event_slots import (
    _AUX, _DATE, _PREP, _TEMP, _UNSAFE, _events, _phrase, _tokens,
)
from interrogative import extract_requests
from slot_align import _requests


def _variants(part):
    temporal = _TEMP.search(part)
    date = None
    if temporal:
        match = _DATE.search(temporal.group())
        if (not match or not re.match(r"\s+(?:in|on|during)\b", temporal.group(), re.I)
                or temporal.group().strip().split(maxsplit=1)[1].casefold() != match.group().casefold()):
            return []
        date = match.group().casefold()
        part = part[:temporal.start()]
    words = _tokens(part)
    if not words:
        return []
    head = words.pop(0)
    if head == "how" and words and words.pop(0) in {"many", "much"}:
        target = "quantity"
    elif head in {"who", "whom", "what"}:
        target = "entity"
    elif head == "when":
        target = "date"
    else:
        return []
    aux = next((i for i, word in enumerate(words) if word in _AUX), None)
    if aux is None:
        if not words or target == "quantity":
            return []
        return [("actor" if target == "entity" else target, (), words[0],
                 _phrase(words[1:]), date, ())]
    noun = _phrase(words[:aux]) if target == "quantity" else ()
    if aux and target != "quantity":
        return []
    tail = words[aux + 1:]
    variants = []
    # The event supplies the predicate boundary. Every possible split is
    # checked against a complete actor phrase and directed event, so a
    # lowercase noun cannot prematurely terminate a multiword actor.
    for index in range(1, len(tail)):
        actor, verb = _phrase(tail[:index]), tail[index]
        if not actor or verb in _AUX or verb in _PREP:
            continue
        rest = _phrase(tail[index + 1:])
        if target == "quantity":
            if not noun or (rest and rest[0] not in _PREP):
                continue
            variants.append(("quantity", actor, verb, noun + rest, date, ()))
        elif target == "entity":
            if rest and rest[0] not in _PREP:
                continue
            variants.append(("object", actor, verb, rest, date, ()))
        else:
            variants.append(("date", actor, verb, rest, date, ()))
    return variants


def read_boundary(question, lines):
    context, parts = _requests(extract_requests(question))
    trace = {"count": max(1, min(3, len(parts))), "tokens": 0, "invalid": False}
    empty = {"answer": None, "evidence": [], "tokens": 0, "countTrace": trace}
    if context or not 1 <= len(parts) <= 2:
        return empty
    variants = [_variants(part) for part in parts]
    if not all(variants):
        return empty
    verbs = {v[2] for group in variants for v in group}
    for line in lines:
        text = line.get("text", "")
        if not isinstance(text, str):
            continue
        for sentence in re.split(r"(?<=[.!?])\s+", text):
            if _UNSAFE.search(_DATE.sub("", sentence)):
                # Keep the same conservative conflict policy as read_events.
                from event_slots import _matches
                if any(_matches(v, token) for v in verbs for token in _tokens(sentence)):
                    return empty
    events = list(_events(lines, verbs))
    bindings = []
    for group in variants:
        matches = []
        for role, actor, verb, obj, date, _ in group:
            for v, a, o, d, qty, index, sentence in events:
                if v != verb or (actor and a != actor):
                    continue
                if date and (not d or not (d.casefold() == date or
                        (date.isdigit() and d.casefold().endswith(date)))):
                    continue
                if role == "actor":
                    if o != obj:
                        continue
                    value = a
                elif role == "object":
                    if obj and (len(o) <= len(obj) or o[-len(obj):] != obj):
                        continue
                    value = o[:-len(obj)] if obj else o
                elif role == "quantity":
                    if o != obj:
                        continue
                    value = qty
                else:
                    if o != obj:
                        continue
                    value = d
                if value:
                    matches.append((role, actor, verb, obj, value, index, sentence))
        # Different predicate boundaries or different values are ambiguous,
        # even when they happen to point at the same sentence.
        identities = {(r, a, v, o, str(value).casefold())
                      for r, a, v, o, value, _, _ in matches}
        if len(identities) != 1:
            return empty
        *_, index, sentence = matches[0]
        bindings.append({"text": sentence, "evidence": [index]})
    return {"answer": "; ".join(b["text"] for b in bindings),
            "evidence": sorted({b["evidence"][0] for b in bindings}),
            "bindings": bindings, "tokens": 0, "countTrace": trace}
