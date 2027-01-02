"""CPU-only fuzzy lexical ranking for independent request slots."""
from collections import Counter
import math
import re

from count_reader import _syntax_count, read_count

_STOP = frozenset("""a an the its their his her my our is are was were be been
has have had do does did will would can could should of in on at for from by to
with as and or it this that what who when where which why how tell me list give
provide identify show please describe regarding about""".split())


def _words(text):
    return [word for word in re.findall(r"[a-z0-9]+", text.casefold()) if word not in _STOP]


def _forms(word):
    forms = {word}
    for suffix in ("s", "es", "ed", "ing", "er"):
        if len(word) > len(suffix) + 2 and word.endswith(suffix):
            root = word[:-len(suffix)]
            forms.update((root, root + "e"))
    return forms


def _grams(word):
    padded = "^" + word + "$"
    return {padded[i:i + 3] for i in range(len(padded) - 2)}


def _similarity(a, b):
    if _forms(a) & _forms(b):
        return 1.0
    if a.isdigit() or b.isdigit() or min(len(a), len(b)) < 4:
        return 0.0
    left, right = _grams(a), _grams(b)
    dice = 2 * len(left & right) / (len(left) + len(right))
    return dice if dice >= 0.55 else 0.0


def _split(question, count):
    if count == 1:
        return [_words(question)], []
    q = question.strip()
    intro = re.match(r"^(?:for|regarding|concerning|about|in|with respect to)\s+([^,?;]+),\s*", q, re.I)
    scope = _words(intro[1]) if intro else []
    if intro:
        q = q[intro.end():]
    if re.search(r";|\?\s+", q):
        parts = re.split(r"\s*;\s*|(?<=\?)\s+", q, maxsplit=1)
    else:
        parts = re.split(r"\s+and\s+", q, maxsplit=1, flags=re.I)
        if len(parts) == 2:
            tail = re.split(r"\s+(?:for|of|on|in|with|from|at|about|regarding)\s+",
                            parts[1], maxsplit=1, flags=re.I)
            if len(tail) == 2:
                parts[1] = tail[0]
                scope.extend(_words(tail[1]))
    if len(parts) != 2:
        return [_words(q), []], scope
    return [_words(part) for part in parts], scope


def soft_selector(question, lines):
    count = _syntax_count(question)
    requests, scope = _split(question, count)
    documents = [_words(line.get("text") or "") if isinstance(line.get("text"), str)
                 else [] for line in lines]
    if count == 2:
        common = set(requests[0]) & set(requests[1])
        scope.extend(sorted(common))
        requests = [[word for word in request if word not in common] for request in requests]
    frequencies = Counter(word for doc in documents for word in set(doc))
    size = len(documents)

    def weight(word):
        return 1 + math.log((size + 1) / (frequencies[word] + 1))

    def match(word, doc):
        return max((_similarity(word, other) for other in doc), default=0.0)

    slots = []
    for request in requests:
        target = list(dict.fromkeys(request))
        ranked = []
        if target:
            for index, doc in enumerate(documents):
                context = [match(word, doc) for word in scope]
                if context and min(context) < 0.65:
                    continue
                matches = [match(word, doc) for word in target]
                if max(matches, default=0) < 0.75:
                    continue
                score = sum(weight(word) * sim for word, sim in zip(target, matches)) / sum(
                    weight(word) for word in target)
                if score >= 0.72:
                    ranked.append((score, index))
        ranked.sort(reverse=True)
        if not ranked:
            slots.append({"status": "absent", "id": None})
        elif len(ranked) > 1 and ranked[0][0] - ranked[1][0] < 0.10:
            slots.append({"status": "ambiguous", "id": None})
        else:
            slots.append({"status": "supported", "id": ranked[0][1]})
    return {"count": count, "slots": slots, "tokens": 0}


def read_soft(mode, question, lines):
    if mode in ("softline", "softrepeat"):
        return read_count("countsyntax", question, lines, infer_fn=soft_selector)
    if mode == "softfact":
        from fact_reader import read_fact_syntax
        return read_fact_syntax(question, lines, soft_selector)
    raise ValueError("unknown soft reader mode")
