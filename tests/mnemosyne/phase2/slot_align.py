"""Conservative lexical alignment of one or two requests to source sentences.

This is an experimental extractive reader. Scores are similarities, not
probabilities. Ambiguous assignments and unsupported subject bindings abstain.
"""
import itertools
import math
import re

from scope_parser import parse_scopes

_WORD = re.compile(r"[\w]+(?:['’][\w]+)?", re.UNICODE)
_STOP = set("a an the is are was were be been do does did has have had will would can could of to for in on at from by with and or who what when where which how many much please give list name identify provide tell me its it their his her".split())
_UNSAFE = re.compile(r"\b(?:if|unless|perhaps|possibly|might|may|could|allegedly|unconfirmed|uncertain|unknown|unavailable|unspecified|undetermined|not|never|no|false|retracted|withdrawn|conditional|pending|unlike|versus)\b|n['’]t\b", re.I)
_SCOPE = re.compile(r"^(?:for|regarding|about|concerning|in)\s+([^,?]+),\s*", re.I)
_NAME = re.compile(r"\b[A-Z][a-z][\w-]*")
_HEAD = set("Who What When Where Which How Please Give List Name Identify Provide Tell For Regarding About Concerning In Is Are Was Were Did Does Do The A An".split())


def _stem(w):
    w = re.sub(r"['’]s$", "", w.casefold())
    if len(w) > 5 and w.endswith("ies"):
        w = w[:-3] + "y"
    elif len(w) > 5 and w.endswith("ing"):
        w = w[:-3]
    elif len(w) > 4 and w.endswith("ed"):
        w = w[:-2]
    elif len(w) > 3 and w.endswith("s") and not w.endswith("ss"):
        w = w[:-1]
    return w[:-1] if len(w) > 3 and w.endswith("e") else w


def _words(text):
    return [_stem(w) for w in _WORD.findall(text) if w.casefold() not in _STOP]


def _grams(w):
    s = "^" + w + "$"
    return {s[i:i+n] for n in (2, 3) for i in range(len(s)-n+1)}


def _sim(a, b):
    if a == b:
        return 1.0
    x, y = _grams(a), _grams(b)
    score = 2 * len(x & y) / (len(x) + len(y))
    return score if score >= .62 and min(len(a), len(b)) >= 4 else 0.0


def _requests(question):
    scope = _SCOPE.match(question.strip())
    context = scope.group(1) if scope else ""
    body = question.strip()[scope.end():] if scope else question.strip()
    parts = []
    for sentence in re.split(r"\?\s*", body):
        if sentence.strip(" .!"):
            parts.extend(parse_scopes(sentence.strip(" .!")))
    return context, parts


def _subjects(context, part):
    names = [w.casefold() for w in _NAME.findall(context + " " + part) if w not in _HEAD]
    # Possessives and named objects identify the subject. Capitalized sentence
    # starters in the request are excluded by the grammatical head list.
    return set(names)


def read_align(question, lines):
    """Return full cited source sentences with no model tokens consumed."""
    context, parts = _requests(question)
    trace = {"count": max(1, min(3, len(parts))), "tokens": 0, "invalid": False}
    empty = {"answer": None, "evidence": [], "bindings": [], "tokens": 0, "countTrace": trace}
    if not 1 <= len(parts) <= 2:
        return empty
    atoms = []
    seen = set()
    for i, line in enumerate(lines):
        text = line.get("text", "")
        if not isinstance(text, str):
            continue
        for sentence in re.split(r"(?<=[.!?])\s+", text.strip()):
            key = " ".join(sentence.casefold().split())
            if not key or key in seen or sentence.endswith("?") or _UNSAFE.search(sentence):
                continue
            seen.add(key)
            atoms.append((i, sentence, set(_words(sentence))))
    if not atoms:
        return empty
    df = {}
    for _, _, words in atoms:
        for word in words:
            df[word] = df.get(word, 0) + 1
    n = len(atoms)
    scores = []
    for part in parts:
        subjects = _subjects(context, part)
        subject_stems = {_stem(w) for w in subjects}
        # An explicit scoped subject must also be present in the evidence.
        if not subjects and not context:
            return empty
        query = set(_words(part)) - subject_stems - set(_words(context))
        if not query:
            return empty
        weights = {w: 1 + math.log((n + 1) / (df.get(w, 0) + 1)) for w in query}
        row = []
        for _, sentence, words in atoms:
            literal = {re.sub(r"['’]s$", "", w.casefold()) for w in _WORD.findall(sentence)}
            if not subjects.issubset(literal) or (context and not set(_words(context)).issubset(words)):
                row.append(0.0)
                continue
            candidates = words - subject_stems - set(_words(context))
            matches = {w: max((_sim(w, v) for v in candidates), default=0) for w in query}
            score = sum(weights[w] * matches[w] for w in query) / sum(weights.values())
            # Require a substantive lexical anchor, not a shared subject.
            row.append(score if any(v >= .8 for v in matches.values()) else 0.0)
        scores.append(row)
    choices = []
    for assignment in itertools.permutations(range(n), len(parts)):
        vals = [scores[j][i] for j, i in enumerate(assignment)]
        if min(vals) >= .60:
            choices.append((sum(vals), assignment, vals))
    choices.sort(reverse=True)
    if not choices or (len(choices) > 1 and choices[0][0] - choices[1][0] < .12):
        return empty
    _, assignment, vals = choices[0]
    for j, i in enumerate(assignment):
        alternatives = [v for k, v in enumerate(scores[j]) if k != i]
        if alternatives and vals[j] - max(alternatives) < .08:
            return empty
    bindings = [{"text": atoms[i][1], "evidence": [atoms[i][0]]} for i in assignment]
    return {"answer": "; ".join(b["text"] for b in bindings),
            "evidence": sorted({atoms[i][0] for i in assignment}), "bindings": bindings,
            "tokens": 0, "countTrace": trace}
