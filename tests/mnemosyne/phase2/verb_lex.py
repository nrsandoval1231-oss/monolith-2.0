"""Lexical retrieval for independent named-object questions."""
import re

from record_reader import _empty
from slot_align import _requests

_WORD = re.compile(r"[A-Za-z]+(?:['’][A-Za-z]+)?|\d+")
_NAME = re.compile(r"\b(?:the\s+)?[A-Z][a-z]+(?:\s+[A-Z][a-z]+)*(?:\s+[a-z]+)?")
_STOP = set("who what where when which how is are was were do does did has have had "
            "the a an for of in on at to from by its it and or please tell me".split())
_BAD = re.compile(r"\b(?:not|never|no|if|unless|might|may|could|would|perhaps|possibly|"
                  r"allegedly|reportedly|apparently|approximately|about|estimated|proposed|"
                  r"planned|expected|forecast|conditional|pending|provisional|uncertain|"
                  r"unknown|unconfirmed|disputed|false|withdrawn|retracted|revoked|"
                  r"incorrect|formerly|either|or|but|unless|only|according)\b|n['’]t\b", re.I)
_SENT = re.compile(r"(?<=[.!?])\s+")


def _stem(word):
    word = word.casefold()
    if word.endswith("ies") and len(word) > 4:
        word = word[:-3] + "y"
    elif word.endswith("ing") and len(word) > 5:
        word = word[:-3]
        if len(word) > 2 and word[-1] == word[-2]:
            word = word[:-1]
    elif word.endswith("ed") and len(word) > 4:
        word = word[:-2]
        if len(word) > 2 and word[-1] == word[-2]:
            word = word[:-1]
    elif word.endswith("s") and not word.endswith("ss") and len(word) > 3:
        word = word[:-1]
    return word[:-1] if word.endswith("e") and len(word) > 3 else word


def _terms(s):
    return {_stem(w) for w in _WORD.findall(s) if w.casefold() not in _STOP}


def _names(s):
    names = []
    for m in _NAME.finditer(s):
        phrase = re.sub(r"^the\s+", "", m.group(), flags=re.I)
        words = phrase.split()
        if words[0].casefold() in _STOP:
            continue
        # A lowercase word is part of the name only after a capitalized name.
        names.append(" ".join(words).casefold())
    return names


def _anchor(s, context):
    names = _names(s)
    if names:
        return max(names, key=lambda x: len(x.split()))
    return context


def _mentions(sentence, name):
    return bool(re.search(r"\b" + re.escape(name).replace(r"\ ", r"\s+") + r"\b", sentence, re.I))


def _score(part, name, sentence):
    anchor = re.search(r"\b" + re.escape(name).replace(r"\ ", r"\s+") + r"\b", sentence, re.I)
    if not anchor:
        return 0
    query = _terms(part) - _terms(name)
    words = _terms(sentence) - _terms(name)
    # At least one requested predicate or attribute must be present.
    if not query or not query.issubset(words):
        return 0
    q_anchor = re.search(r"\b" + re.escape(name).replace(r"\ ", r"\s+") + r"\b", part, re.I)
    if q_anchor:
        before = _terms(part[:q_anchor.start()]) - _terms(name)
        after = _terms(part[q_anchor.end():]) - _terms(name)
        if before and not (before & _terms(sentence[:anchor.start()])):
            return 0
        if after and not (after & _terms(sentence[anchor.end():])):
            return 0
    # A longer named object sharing the requested name is a distractor.
    tail = re.match(r"\s+([A-Za-z]+)", sentence[anchor.end():])
    if tail and tail[1].casefold() not in _STOP and _stem(tail[1]) not in query:
        return 0
    return len(query & words) / len(query | words)


def read_pair(question, lines):
    empty = _empty(question)
    context, parts = _requests(question)
    # The scope parser does not split a coordinated WH clause in every form.
    parts = [piece for part in parts for piece in
             re.split(r"\s+and\s+(?=(?:who|what|where|when|which|how)\b)", part, flags=re.I)]
    empty["countTrace"]["count"] = max(1, min(3, len(parts)))
    if not 1 <= len(parts) <= 2:
        return empty
    shared = _anchor(context, "") if context else ""
    requests = []
    for part in parts:
        name = _anchor(part, shared)
        if not name or _BAD.search(part):
            return empty
        requests.append((part, name))
        shared = name
    atoms = []
    for i, line in enumerate(lines):
        text = line.get("text", "")
        if not isinstance(text, str):
            continue
        for sentence in _SENT.split(text.strip()):
            if sentence:
                atoms.append((i, sentence))
    bindings = []
    for part, name in requests:
        candidates = []
        for i, sentence in atoms:
            score = _score(part, name, sentence)
            if _BAD.search(sentence) and _mentions(sentence, name):
                return empty
            if (_BAD.search(sentence) and re.search(
                    r"\b(?:that|this|the|the earlier|the preceding)\s+(?:claim|statement|figure|report|value|identification)\b",
                    sentence, re.I)):
                return empty
            if score and sentence.endswith((".", "!")) and not _BAD.search(sentence):
                # Reject compound or reported assertions with uncertain attribution.
                if re.search(r"[,;:?]|\b(?:and|that|which|said|says|claimed|claims|reportedly)\b", sentence, re.I):
                    return empty
                candidates.append((score, i, sentence))
        if not candidates:
            return empty
        # Distinct assertions for the same request are unsafe even if scores differ.
        unique = {s.casefold() for _, _, s in candidates}
        if len(unique) != 1:
            return empty
        _, i, sentence = max(candidates, key=lambda row: (row[0], -row[1]))
        bindings.append({"text": sentence, "evidence": [i]})
    if len({b["text"] for b in bindings}) != len(bindings):
        return empty
    return {"answer": "; ".join(b["text"] for b in bindings),
            "evidence": sorted({b["evidence"][0] for b in bindings}),
            "bindings": bindings, "tokens": 0, "countTrace": empty["countTrace"]}
