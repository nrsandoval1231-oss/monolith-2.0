"""Directed event alignment for a restricted active-voice grammar.

Events retain original sentence and line provenance. Unrecognized syntax and
competing values abstain. This is an experimental reader.
"""
import re

from interrogative import extract_requests
from slot_align import _requests

_TOKEN = re.compile(r"[\w]+(?:['ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬ÃƒÂ¢Ã¢â‚¬Å¾Ã‚Â¢][\w]+)?", re.UNICODE)
_MONTH = r"(?:January|February|March|April|May|June|July|August|September|October|November|December)"
_DATE = re.compile(r"\b(?:" + _MONTH + r"\s+(?:\d{1,2}(?:,?\s+\d{4})?|\d{4})|\d{4}-\d{2}-\d{2}|\d{4})\b", re.I)
_TEMP = re.compile(r"\s+(?:in|on|during|by|at|since|before|after)\s+(?:" + _MONTH + r"\s+(?:\d{1,2}(?:,?\s+\d{4})?|\d{4})|\d{4}-\d{2}-\d{2}|\d{4})\b.*$", re.I)
_UNSAFE = re.compile(r"\b(?:if|unless|might|could|would|should|may|perhaps|allegedly|not|never|no|false|retracted|withdrawn|or|either|formerly|hypothetically|pending)\b|n['ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬ÃƒÂ¢Ã¢â‚¬Å¾Ã‚Â¢]t\b", re.I)
_AUX = {"did", "does", "do", "has", "have", "had", "will", "can", "was", "were", "is", "are"}
_PREP = {"in", "on", "at", "during", "by", "since", "before", "after", "for", "from", "with", "to"}
_NUMBER = re.compile(r"^\d+$")


def _forms(word):
    """Small regular inflection family; exact matching avoids fuzzy role swaps."""
    w = word.casefold()
    out = {w, w + "s", w + "ed", w + "ing"}
    if w.endswith("e"):
        out.update({w + "d", w[:-1] + "ing"})
    if w.endswith("y") and len(w) > 1 and w[-2] not in "aeiou":
        out.update({w[:-1] + "ies", w[:-1] + "ied"})
    if w.endswith(("s", "x", "z", "ch", "sh", "o")):
        out.add(w + "es")
    if len(w) >= 3 and w[-1] not in "aeiouwxy" and w[-2] in "aeiou" and w[-3] not in "aeiou":
        out.update({w + w[-1] + "ed", w + w[-1] + "ing"})
    return out


def _matches(query, token):
    roots = {query}
    if query.endswith("ed") and len(query) > 3:
        roots.update({query[:-2], query[:-1]})
        if len(query) > 4 and query[-3] == query[-4]:
            roots.add(query[:-3])
        if query.endswith("ied"):
            roots.add(query[:-3] + "y")
    if query.endswith("s") and len(query) > 3:
        roots.add(query[:-1])
    return any(token in _forms(root) for root in roots)

def _tokens(s):
    return [x.casefold() for x in _TOKEN.findall(s)]


def _phrase(words):
    return tuple(w for w in words if w not in {"the", "a", "an"})


def _queries(parts):
    queries = []
    for part in parts:
        temporal = _TEMP.search(part)
        requested_date = None
        if temporal:
            if not re.match(r"\s+(?:in|on|during)\b", temporal.group(), re.I):
                return []
            date_match = _DATE.search(temporal.group())
            if not date_match or temporal.group().strip().casefold().split(maxsplit=1)[1] != date_match.group().casefold():
                return []
            requested_date = date_match.group().casefold()
            part = part[:temporal.start()]
        w = _tokens(part)
        if not w:
            return []
        kind = w.pop(0)
        if kind == "how":
            if not w or w.pop(0) not in {"many", "much"}:
                return []
            target = "quantity"
        elif kind in {"who", "whom", "what", "which"}:
            target = "entity"
        elif kind == "when":
            target = "date"
        else:
            return []
        if not w:
            return []
        if target == "quantity" and w[0] not in _AUX:
            aux = next((i for i, token in enumerate(w) if token in _AUX), None)
            if aux is None or aux == 0 or aux + 2 >= len(w):
                return []
            noun = w[:aux]
            remainder = w[aux + 1:]
            raw = _TOKEN.findall(part)
            pos = next((i for i in range(1, len(remainder))
                        if raw[-len(remainder)+i][:1].islower()), None)
            if pos is None or pos != len(remainder)-1:
                return []
            actor, verb, rest = remainder[:pos], remainder[pos], noun
            if verb in _AUX or not verb.isalpha():
                return []
            queries.append(("quantity", _phrase(actor), verb, _phrase(rest), requested_date))
            continue
        if w[0] in _AUX:
            w.pop(0)
            # The subject is bounded by the next verb. Proper names retain
            # their original casing, so use original tokens to locate it.
            raw = _TOKEN.findall(part)
            if len(raw) < 4:
                return []
            pos = next((i for i in range(1, len(w)) if raw[-len(w)+i][:1].islower()
                        and w[i] not in {"the", "a", "an"}), None)
            if pos is None:
                return []
            actor, verb, rest = w[:pos], w[pos], w[pos+1:]
            if target in {"entity", "quantity"}:
                role = "object"
            else:
                role = target
        else:
            actor, verb, rest = [], w[0], w[1:]
            role = "actor" if target == "entity" else target
            if target == "quantity":
                return []
        if verb in _AUX or verb in _PREP or not verb.isalpha():
            return []
        queries.append((role, _phrase(actor), verb, _phrase(rest), requested_date))
    return queries


def _events(lines, verbs):
    for i, line in enumerate(lines):
        text = line.get("text", "")
        if not isinstance(text, str):
            continue
        for sentence in re.split(r"(?<=[.!?])\s+", text.strip()):
            if not sentence or sentence.endswith("?"):
                continue
            # Dates are removed from the predicate span before safety checks
            # so the month May cannot be mistaken for a modal.
            safe = _DATE.sub("", sentence)
            if _UNSAFE.search(safe):
                continue
            temporal = _TEMP.search(sentence.rstrip(".!"))
            date = (_DATE.search(temporal.group()) if temporal and re.match(
                r"\s+(?:in|on|during)\b", temporal.group(), re.I) else None)
            core = _TEMP.sub("", sentence.rstrip(".!"))
            words = _tokens(core)
            if words and words[0] in _PREP:
                continue
            for verb in verbs:

                hits = [j for j, w in enumerate(words) if _matches(verb, w)]
                if len(hits) != 1:
                    continue
                j = hits[0]
                if j == 0:
                    continue
                actor = _phrase(words[:j])
                tail = words[j+1:]
                if any(w in _AUX for w in actor) or "by" in tail:
                    continue
                qty = tuple(w for w in tail if _NUMBER.fullmatch(w))
                obj = _phrase([w for w in tail if not _NUMBER.fullmatch(w)])
                if not actor:
                    continue
                yield verb, actor, obj, date.group() if date else None, qty, i, sentence


def read_events(question, lines):
    """Return original evidence sentences for uniquely bound directed events."""
    context, parts = _requests(extract_requests(question))
    trace = {"count": max(1, min(3, len(parts))), "tokens": 0, "invalid": False}
    empty = {"answer": None, "evidence": [], "tokens": 0, "countTrace": trace}
    if context or not 1 <= len(parts) <= 2:
        return empty
    queries = _queries(parts)
    if len(queries) != len(parts):
        return empty
    verbs = {q[2] for q in queries}
    # A conflicting or hypothetical statement about a queried predicate
    # cannot be silently discarded in favor of an affirmative statement.
    for line in lines:
        text = line.get("text", "")
        if not isinstance(text, str):
            continue
        for sentence in re.split(r"(?<=[.!?])\s+", text):
            if _UNSAFE.search(_DATE.sub("", sentence)) and any(
                _matches(verb, token) for verb in verbs for token in _tokens(sentence)
            ):
                return empty
    events = list(_events(lines, verbs))
    bindings = []
    for role, actor, verb, obj, requested_date in queries:
        candidates = []
        for v, a, o, date, qty, i, sentence in events:
            if requested_date and (not date or not (date.casefold() == requested_date or
                    (requested_date.isdigit() and date.casefold().endswith(requested_date)))):
                continue
            if v != verb or (actor and a != actor):
                continue
            if role == "actor" and o != obj:
                continue
            if role == "object" and obj:
                continue
            if role in {"date", "quantity"} and (not actor or o != obj):
                continue
            value = {"actor": a, "object": o, "date": date, "quantity": qty}[role]
            if not value:
                continue
            candidates.append((value, i, sentence))
        if not candidates or len({str(c[0]).casefold() for c in candidates}) != 1:
            return empty
        _, i, sentence = candidates[0]
        bindings.append({"text": sentence, "evidence": [i]})
    return {"answer": "; ".join(b["text"] for b in bindings),
            "evidence": sorted({b["evidence"][0] for b in bindings}),
            "bindings": bindings, "tokens": 0, "countTrace": trace}
