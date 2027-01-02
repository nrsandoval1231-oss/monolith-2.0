"""Directed verb-role frames for paired questions about a shared object.

A restricted active/passive grammar generates exact question forms from
literal assertions. Unrecognized forms and competing assertions abstain.
"""
import re

from event_slots import _forms
from record_reader import _empty

_WORD = re.compile(r"[\w]+(?:['’][\w]+)?")
_UNSAFE = re.compile(
    r"\b(?:not|never|no|might|may|could|would|should|will|perhaps|possibly|"
    r"allegedly|reportedly|unknown|unconfirmed|if|unless|or|either|formerly|"
    r"retracted|withdrawn|planned|proposed|estimated|approximately|about|roughly|"
    r"pending|alleged|supposedly|apparently|between|under|over|but|although|"
    r"said|claimed|claims|reported|reports|and)\b|n['’]t\b", re.I)
_IRREGULAR = {
    "make": {"made"}, "write": {"wrote", "written"}, "build": {"built"},
    "take": {"took", "taken"}, "give": {"gave", "given"}, "send": {"sent"},
    "find": {"found"}, "keep": {"kept"}, "hold": {"held"}, "sell": {"sold"},
    "buy": {"bought"}, "create": {"created"}, "draw": {"drew", "drawn"},
    "lead": {"led"}, "do": {"did", "done"}, "put": {"put"},
    "set": {"set"}, "read": {"read"}, "speak": {"spoke", "spoken"},
}
_AUX = {"did", "does", "do", "was", "were", "is", "are", "has", "had", "have"}
_PREP = {"in", "on", "at", "during", "by", "from", "near", "inside", "under", "beside"}
_MONTH = set("january february march april may june july august september october november december".split())


def _words(text):
    return [w.casefold() for w in _WORD.findall(text) if w.casefold() not in {"the", "a", "an"}]


def _verbs(base):
    return _forms(base) | _IRREGULAR.get(base, set())


def _bases(queries):
    words = {w for q in queries for w in q if w.isalpha() and w not in _AUX
             and w not in {"who", "what", "where", "when", "by"}}
    bases = set(words)
    for word in words:
        candidates = {word[:-1], word[:-2], word[:-3], word[:-2] + "e"}
        candidates.update(root for root, forms in _IRREGULAR.items() if word in forms)
        bases.update(root for root in candidates if root and word in _verbs(root))
    return bases


def _questions(question):
    q = question.strip()
    scope = re.match(r"^(?:For|Regarding|Concerning|About)\s+([^,?]+),\s*", q, re.I)
    topic = _words(scope[1]) if scope else []
    if scope:
        q = q[scope.end():]
    q = re.sub(r"\s+and\s+(?=(?:who|what|where|when)\b)", "? ", q, flags=re.I)
    parts = re.findall(r"[^?]+\?", q)
    if not 1 <= len(parts) <= 2 or "".join(parts).strip() != q:
        return []
    result = []
    for part in parts:
        w = _words(part)
        if not w or w[0] not in {"who", "what", "where", "when"}:
            return []
        if "it" in w:
            if not topic:
                return []
            i = w.index("it")
            w = w[:i] + topic + w[i + 1:]
        result.append(tuple(w))
    return result


def _time(words):
    return any(w in _MONTH or re.fullmatch(r"\d{4}(?:\d+)?", w) or
               w in {"yesterday", "today", "tomorrow", "monday", "tuesday", "wednesday",
                     "thursday", "friday", "saturday", "sunday"} for w in words)


def _question_forms(actor, verb, base, obj, adjunct, unsafe=False):
    """Generate questions with explicit directed argument boundaries."""
    forms = set()
    if obj and adjunct:
        kind = "when" if _time(adjunct) else "where"
        for aux in ("was", "were", "is", "are"):
            forms.add(tuple([kind, aux] + obj + [verb]))
    if not actor or not obj:
        return forms
    v = verb
    for aux in ("did", "does", "do"):
        forms.add(tuple(["what", aux] + actor + [base]))
    for tail in {tuple(obj), tuple(obj + adjunct)}:
        t = list(tail)
        for form in (_verbs(base) if unsafe else {v}):
            forms.add(tuple(["who", form] + t))
        for aux in ("did", "does", "do"):
            forms.add(tuple(["what", aux] + actor + [base] + t))
    if adjunct:
        kind = "when" if _time(adjunct) else "where"
        for aux in ("did", "does", "do"):
            forms.add(tuple([kind, aux] + actor + [base] + obj))
    # Passive questions retain the object and the actual predicate.
    for aux in ("was", "were", "is", "are"):
        forms.add(tuple(["who", aux] + obj + [v, "by"]))
        forms.add(tuple(["who", aux] + obj + [v, "by"] + []))
        if adjunct:
            kind = "when" if _time(adjunct) else "where"
            forms.add(tuple([kind, aux] + obj + [v] + ["by"] + actor))
            forms.add(tuple([kind, aux] + obj + [v]))
    return forms


def _events(sentence, bases):
    words = _words(sentence)
    # Remove explicit negation and modality only for conflict detection.
    clean = [w for w in words if w not in {"not", "never", "no", "might", "may",
             "could", "would", "should", "will", "possibly", "perhaps", "roughly",
             "approximately", "allegedly", "reportedly"}]
    clean = [w for w in clean if w not in {"did", "does", "do"}]
    for i, token in enumerate(clean):
        for base in bases:
            if token not in _verbs(base) or i == 0:
                continue
            left, right = clean[:i], clean[i + 1:]
            if left[-1] in {"was", "were", "is", "are", "been"}:
                obj = left[:-1]
                if "by" not in right:
                    if right and right[0] in _PREP:
                        yield [], token, base, obj, right
                    continue
                j = right.index("by")
                actor = right[j + 1:]
                if not actor:
                    continue
                yield actor, token, base, obj, right[:j]
                continue
            if not right:
                continue
            j = next((j for j in range(1, len(right)) if right[j] in _PREP), None)
            if j is None:
                yield left, token, base, right, []
            else:
                yield left, token, base, right[:j], right[j:]


def read_pair(question, lines):
    empty = _empty(question)
    queries = _questions(question)
    if not queries or len(set(queries)) != len(queries):
        return empty
    # Candidate stems come only from the request. Inflections are exact.
    bases = _bases(queries)
    hits = [dict() for _ in queries]
    unsafe = set()
    for i, line in enumerate(lines):
        text = line.get("text", "")
        if not isinstance(text, str):
            continue
        for sentence in re.split(r"(?<=[.!?])\s+", text.strip()):
            for actor, verb, base, obj, adjunct in _events(sentence, bases):
                forms = _question_forms(actor, verb, base, obj, adjunct, bool(_UNSAFE.search(sentence)))
                for n, q in enumerate(queries):
                    if q not in forms:
                        continue
                    if (_UNSAFE.search(sentence) or not sentence.endswith(".")
                            or re.search(r"[,;:?()\[\]{}\"“”]", sentence)):
                        unsafe.add(n)
                        continue
                    # Distinct answers for the requested role are conflicts.
                    kind = q[0]
                    value = actor if kind == "who" else adjunct if kind in {"where", "when"} else obj
                    hits[n].setdefault(tuple(value), (i, sentence))
    if unsafe or any(len(h) != 1 for h in hits):
        return empty
    chosen = [next(iter(h.values())) for h in hits]
    bindings = [{"text": s, "evidence": [i]} for i, s in chosen]
    return {"answer": "; ".join(b["text"] for b in bindings),
            "evidence": sorted({i for i, _ in chosen}), "bindings": bindings,
            "tokens": 0, "countTrace": {"count": len(queries), "tokens": 0, "invalid": False}}
