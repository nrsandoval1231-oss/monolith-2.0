"""Reconstruct explicit declarative frames and align a single answer gap.

This deliberately narrow reader accepts exact inflectional skeletons. Each
 answer is a literal source sentence, never a generated completion.
"""
import re

from slot_align import _requests, _stem

_WORD = re.compile(r"[\w]+(?:['’][\w]+)?")
_DROP = set("a an the is are was were be been do does did has have had".split())
_MODAL = re.compile(
    r"\b(?:if|unless|might|could|would|will|shall|perhaps|possibly|"
    r"planned|plans|expected|proposed|pending|uncertain|unknown|unconfirmed|"
    r"allegedly|not|never|false|retracted|withdrawn|superseded)\b|n['’]t\b|"
    r"\bmay(?=\s+(?:be|have|start|end|lead|cost|reach|change|remain|include)\b)|\b(?-i:may)\b", re.I)
_DATE = re.compile(r"\b(?:\d{4}|\d{1,2}[/.-]\d{1,2}|january|february|march|april|"
                   r"may|june|july|august|september|october|november|december|"
                   r"monday|tuesday|wednesday|thursday|friday|saturday|sunday|yesterday|today)\b", re.I)
_NUMBER = re.compile(r"^(?:\d+|zero|one|two|three|four|five|six|seven|eight|nine|ten|"
                     r"eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|"
                     r"eighteen|nineteen|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety)$", re.I)
_QUANTITIES = set("budget cost price capacity count size amount total number duration distance weight length height rate volume revenue population".split())
_REF = re.compile(r"^(?:this|that|the (?:earlier|previous|original))\s+"
                  r"(?:claim|figure|estimate|value|statement|report|number|assertion)\b", re.I)


def _raw(text):
    return [re.sub(r"['’]s$", "", w) for w in _WORD.findall(text)
            if w.casefold() not in _DROP]


def _key(words):
    return [_stem(w) for w in words]


def _frame(context, part):
    words = _raw(part)
    if not words:
        return None
    head = words[0].casefold()
    if head not in {"who", "what", "which", "when", "where", "how"}:
        return None
    body = words[1:]
    lower = [w.casefold() for w in body]
    if head == "how":
        if len(body) < 3 or lower[0] != "many":
            return None
        noun, body = body[1], body[2:]
        return "number", _key(body + [noun]), len(body)
    if context:
        context_words = _raw(context)
        body = [v for w in body for v in
                (context_words if w.casefold() in {"it", "its"} else [w])]
    if not body:
        return None
    # In a subject question the missing subject precedes the verb.
    original = part.casefold().split()
    subject_wh = head in {"who", "what"} and len(original) > 1 and original[1] not in _DROP
    if subject_wh:
        return ("person" if head == "who" else "entity"), _key(body), 0
    kind = {"who": "person", "when": "date", "where": "place"}.get(head, "entity")
    # A possessive property request is a value request after the property.
    if head in {"what", "which"} and re.search(r"['’]s\s+\w", part):
        kind = "number" if body[-1].casefold() in _QUANTITIES else "value"
    elif head in {"what", "which"} and len(body) > 1 and body[0].casefold() in _QUANTITIES:
        kind = "number"
    return kind, _key(body), len(body)


def _typed(kind, gap):
    if not 1 <= len(gap) <= 7:
        return False
    low = [w.casefold() for w in gap]
    if any(w in {"and", "or", "but", "because", "if", "unless"} for w in low):
        return False
    if kind == "date":
        return bool(_DATE.search(" ".join(gap)))
    if kind == "number":
        return bool(_NUMBER.fullmatch(gap[0]))
    if kind == "person":
        return any(w[0].isupper() and w.casefold() not in
                   {"the", "a", "an", "by"} for w in gap)
    if kind == "place":
        return len(gap) >= 2 and low[0] in {"in", "at", "near", "from", "to"}
    return any(w not in {"of", "for", "by", "in", "at", "to", "from"} for w in low)


def _align(kind, skeleton, position, text):
    raw = _raw(_MODAL.sub(" ", text))
    keys = _key(raw)
    left, right = skeleton[:position], skeleton[position:]
    if len(keys) <= len(skeleton) or keys[:len(left)] != left:
        return False
    if right and keys[-len(right):] != right:
        return False
    end = len(raw) - len(right) if right else len(raw)
    return _typed(kind, raw[len(left):end])


def read_gap(question, lines):
    """Return literal, independently aligned sentences or abstain."""
    context, parts = _requests(question)
    trace = {"count": max(1, min(3, len(parts))), "tokens": 0, "invalid": False}
    empty = {"answer": None, "evidence": [], "tokens": 0, "countTrace": trace}
    if not 1 <= len(parts) <= 2:
        return empty
    frames = [_frame(context, part) for part in parts]
    if any(not f for f in frames):
        return empty
    bindings = []
    for kind, skeleton, position in frames:
        if not skeleton:
            return empty
        matches = {}
        for i, line in enumerate(lines):
            text = line.get("text", "")
            if not isinstance(text, str):
                continue
            previous_match = False
            for sentence in re.split(r"(?<=[.!?])\s+", text.strip()):
                if not sentence:
                    continue
                if _REF.match(sentence) and previous_match and _MODAL.search(sentence):
                    return empty
                matched = _align(kind, skeleton, position, sentence)
                previous_match = matched
                if not matched:
                    continue
                if _MODAL.search(sentence) or sentence.endswith("?"):
                    return empty
                key = " ".join(sentence.casefold().split()).rstrip(".!?")
                matches.setdefault(key, {"text": sentence, "evidence": [i]})
        if len(matches) != 1:
            return empty
        bindings.append(next(iter(matches.values())))
    if len({b["text"].casefold() for b in bindings}) != len(bindings):
        return empty
    return {"answer": "; ".join(b["text"] for b in bindings),
            "evidence": sorted({b["evidence"][0] for b in bindings}),
            "bindings": bindings, "tokens": 0, "countTrace": trace}
