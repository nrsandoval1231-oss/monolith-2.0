"""Deterministic lexical source selection for the CPU-only reader controls."""
import re

from count_reader import _syntax_count, read_count

_STOP = frozenset("""a an the its their his her my our is are was were be been
has have had do does did will would can could should of in on at for from by to
with as and or it this that what who when where which why how tell me list give
provide identify show please describe regarding about""".split())


def _terms(text):
    words = re.findall(r"[a-z0-9]+", text.casefold())
    return {_stem(w) for w in words if w not in _STOP}


def _stem(word):
    # Small inflection normalization, kept deliberately conservative.
    if len(word) > 4 and word.endswith("er"):
        word = word[:-2]
    if len(word) > 5 and word.endswith("ies"):
        return word[:-3] + "y"
    if len(word) > 5 and word.endswith("ing"):
        word = word[:-3]
    elif len(word) > 4 and word.endswith("ed"):
        word = word[:-2]
    elif len(word) > 3 and word.endswith("s") and not word.endswith("ss"):
        word = word[:-1]
    if len(word) > 3 and word.endswith("e"):
        word = word[:-1]
    return word


def _requests(question, count):
    if count == 1:
        return [question], set()
    intro = re.match(r"^(?:for|regarding|concerning|about|in|with respect to)\s+([^,?;]+),\s*", question.strip(), flags=re.I)
    scope = _terms(intro[1]) if intro else set()
    q = question.strip()[intro.end():] if intro else question.strip()
    parts = re.split(r"\s*;\s*|(?<=\?)\s+|\s+and\s+", q, maxsplit=1, flags=re.I)
    if len(parts) != 2:
        return [q, ""], set()
    # A trailing scope qualifies both coordinated requests.
    tail = re.split(r"\s+(?:for|of|on|in|with|from|at|about|regarding)\s+", parts[1], maxsplit=1, flags=re.I)
    if len(tail) == 2:
        return [parts[0], tail[0]], scope | _terms(tail[1])
    return parts, scope


def selector(question, lines):
    count = _syntax_count(question)
    requests, shared = _requests(question, count)
    terms = [_terms(request) for request in requests]
    if count == 2:
        common = terms[0] & terms[1]
        shared |= common
    specific = [t - shared for t in terms]
    slots = []
    for target in specific:
        ranked = []
        for i, line in enumerate(lines):
            source = line.get("text")
            if not isinstance(source, str):
                continue
            words = _terms(source)
            hits = target & words
            if not hits:
                continue
            # Require every requested lexical head. Shared context breaks ties
            # and prevents selecting a passage about a different subject.
            if hits != target or (shared and not shared <= words):
                continue
            ranked.append(i)
        if len(ranked) == 1:
            slots.append({"status": "supported", "id": ranked[0]})
        else:
            slots.append({"status": "ambiguous" if ranked else "absent", "id": None})
    return {"count": count, "slots": slots, "tokens": 0}


def read_cpu(mode, question, lines):
    if mode in ("linecpu", "repeatcpu"):
        return read_count("countsyntax", question, lines, infer_fn=selector)
    if mode == "factcpu":
        from fact_reader import read_fact_syntax
        return read_fact_syntax(question, lines, selector)
    raise ValueError("unknown CPU reader mode")
