"""Independent role and competing-assertion check for lexical proposals."""
import re

from verb_frame import _bases, _events, _question_forms, _questions, _words

_SENT = re.compile(r"(?<=[.!?])\s+")
_NEG = re.compile(r"\b(?:not|never|denied|deny|denies|false|incorrect|retracted|withdrawn|revoked|"
                  r"unconfirmed|disputed|rescinded|untrue)\b|n['’]t\b", re.I)
_MODAL = re.compile(r"\b(?:if|unless|might|may|could|would|perhaps|possibly|allegedly|"
                    r"proposed|planned|supposedly|reportedly|pending|either|or)\b", re.I)
_DETAIL = re.compile(
    r"\b(?:that same|this same|that|this|the same|the relevant|the earlier|the)\s+"
    r"(?:detail|claim|statement|figure|value|answer|assertion|identification|record)\b", re.I)
_OTHER = re.compile(r"\b(?:another|second|different|alternative|other)\s+"
                    r"(?:record|source|account|entry|report|version|figure|value)\b", re.I)
_GIVES = re.compile(r"\b(?:gives?|gave|lists?|listed|states?|stated|recorded|"
                    r"names?|named|shows?|showed|says?|said|puts?|reports?|reported|"
                    r"identifies|identified)\s+(.+?)(?:\s+for\s+|[.!?]?$)", re.I)


def _hits(sentence, queries, bases):
    """Extract directed values, including from negated or qualified clauses."""
    for actor, verb, base, obj, adjunct in _events(sentence, bases):
        forms = _question_forms(actor, verb, base, obj, adjunct, True)
        for n, query in enumerate(queries):
            if query in forms:
                value = actor if query[0] == "who" else adjunct if query[0] in {"where", "when"} else obj
                yield n, tuple(value)


def _value(words):
    """Normalize a value after removing a leading locative preposition."""
    words = tuple(words)
    return words[1:] if words and words[0] in {"in", "at", "on", "during", "by"} else words


def accepts(question, lines, result):
    """Require ordered, cited values and reject competing evidence for each request."""
    if not isinstance(result, dict) or not result.get("answer"):
        return False
    queries = _questions(question)
    bindings = result.get("bindings")
    if not queries or not isinstance(bindings, list) or len(bindings) != len(queries):
        return False
    if result["answer"] != "; ".join(b.get("text", "") for b in bindings if isinstance(b, dict)):
        return False
    bases = _bases(queries)
    proposed = []
    for n, binding in enumerate(bindings):
        if not isinstance(binding, dict):
            return False
        indices = binding.get("evidence")
        sentence = binding.get("text")
        if not isinstance(sentence, str) or not isinstance(indices, list) or not indices:
            return False
        if any(type(i) is not int or not 0 <= i < len(lines) for i in indices):
            return False
        if _NEG.search(sentence) or _MODAL.search(sentence):
            return False
        if not any(sentence in _SENT.split(lines[i].get("text", "").strip()) for i in indices):
            return False
        values = {v for k, v in _hits(sentence, queries, bases) if k == n and v}
        if len(values) != 1:
            return False
        proposed.append(values.pop())
    previous = set()
    for line in lines:
        text = line.get("text", "")
        if not isinstance(text, str):
            return False
        for sentence in _SENT.split(text.strip()):
            hits = list(_hits(sentence, queries, bases))
            current = {k for k, _ in hits}
            for k, value in hits:
                if value != proposed[k] or _NEG.search(sentence) or _MODAL.search(sentence):
                    return False
            # An implicit reference only inherits scope from the preceding assertion.
            if not current and previous and _DETAIL.search(sentence):
                if _NEG.search(sentence) or _MODAL.search(sentence):
                    return False
                if _OTHER.search(sentence):
                    match = _GIVES.search(sentence)
                    if not match or _value(_words(match[1])) not in [_value(v) for v in proposed]:
                        return False
                    # Agreement must be with the referenced proposition.
                    if any(_value(_words(match[1])) != _value(proposed[k]) for k in previous):
                        return False
                current = previous
            previous = current
    return True
