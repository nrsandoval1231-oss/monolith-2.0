"""Extract paired answers using question types as hints and directed roles as anchors."""
import re

from record_reader import _empty
from verb_frame import _AUX, _UNSAFE, _bases, _events, _question_forms, _verbs, _words

_SENT = re.compile(r"(?<=[.!?])\s+")
_TYPED = re.compile(r"^(what|which)\s+([a-z][a-z-]*)\s+", re.I)
_PREPS = {"in", "on", "at", "from", "for", "with", "by", "of", "to", "near", "under"}


def _queries(question):
    scope = re.match(r"^(?:for|regarding|concerning|about)\s+([^,?]+),\s*", question.strip(), re.I)
    topic = _words(scope[1]) if scope else []
    body = question.strip()[scope.end():] if scope else question.strip()
    body = re.sub(r"\s+and\s+(?=(?:who|what|which|where|when)\b)", "? ", body, flags=re.I)
    parts = re.findall(r"[^?]+\?", body)
    if len(parts) != 2 or "".join(parts).strip() != body:
        return []
    queries = []
    for part in parts:
        part = part.strip()
        typed = False
        m = _TYPED.match(part)
        if m:
            # A bare WH verb is followed by its object, often an article.
            raw_next = part[m.end():].split()
            bare = bool(raw_next and raw_next[0].casefold() in {"the", "a", "an", "this", "that"})
            # An auxiliary after what is already a complete WH head.
            if bare:
                part = "what " + part[m.start(2):]
            elif m[2].casefold() not in _AUX and m[2].casefold() not in {"do", "does", "did"}:
                typed = True
                part = "what " + part[m.end():]
            else:
                part = "what " + part[m.start(2):]
        words = _words(part)
        if not words or words[0] not in {"who", "what", "where", "when"}:
            return []
        if "it" in words:
            if not topic:
                return []
            at = words.index("it")
            words = words[:at] + topic + words[at + 1:]
        queries.append((tuple(words), typed))
    return queries if any(typed for _, typed in queries) else []


def _typed_values(q, sentence, bases):
    """Match exact argument sequences around the requested verb and answer slot."""
    words = [w for w in _words(sentence) if w not in
             {"might", "may", "could", "would", "should", "will", "not", "never",
              "perhaps", "possibly", "allegedly", "reportedly"}]
    q = list(q)
    if len(q) < 3:
        return
    for n in range(1, len(q)):
        verb = q[n]
        for base in bases:
            if verb not in _verbs(base):
                continue
            if n == 1:  # What covers the object? The answer is the subject.
                rest = q[2:]
                for j in range(1, len(words)):
                    if words[j] in _verbs(base) and words[j + 1:] == rest:
                        yield tuple(words[:j])
            elif q[1] in {"did", "does", "do"} and n > 2:
                actor, tail = q[2:n], q[n + 1:]
                for j in range(len(actor), len(words)):
                    if words[:len(actor)] != actor or words[j] not in _verbs(base):
                        continue
                    if j != len(actor):
                        continue
                    rest = words[j + 1:]
                    if tail and (len(rest) <= len(tail) or rest[-len(tail):] != tail):
                        continue
                    value = rest[:-len(tail)] if tail else rest
                    if value and not any(w in _PREPS for w in value):
                        yield tuple(value)
            elif q[1] in {"is", "are", "was", "were"} and n == 2:
                # What material is used for X? VALUE is used for X.
                suffix = [q[1], verb] + q[n + 1:]
                if len(words) > len(suffix) and words[-len(suffix):] == suffix:
                    yield tuple(words[:-len(suffix)])
            elif q[1] in {"is", "are", "was", "were"} and n > 2:
                # What was X covered with? X was covered with VALUE.
                subject, tail = q[2:n], q[n + 1:]
                prefix = subject + [q[1], verb] + tail
                if words[:len(prefix)] == prefix and len(words) > len(prefix):
                    yield tuple(words[len(prefix):])


def read_pair(question, lines):
    empty = _empty(question)
    queries = _queries(question)
    if not queries or len(set(q for q, _ in queries)) != 2:
        return empty
    empty["countTrace"]["count"] = 2
    bases = _bases([q for q, _ in queries])
    hits = [dict(), dict()]
    unsafe = set()
    for i, line in enumerate(lines):
        text = line.get("text", "")
        if not isinstance(text, str):
            continue
        for sentence in _SENT.split(text.strip()):
            for k, (q, typed) in enumerate(queries):
                if typed:
                    values = list(_typed_values(q, sentence, bases))
                else:
                    values = []
                    for actor, verb, base, obj, adjunct in _events(sentence, bases):
                        if q in _question_forms(actor, verb, base, obj, adjunct, bool(_UNSAFE.search(sentence))):
                            values.append(tuple(actor if q[0] == "who" else adjunct if q[0] in {"where", "when"} else obj))
                if not values:
                    continue
                if (_UNSAFE.search(sentence) or not sentence.endswith(".")
                        or re.search(r"[,;:?()\[\]{}\"“”]", sentence)):
                    unsafe.add(k)
                    continue
                for value in values:
                    if value:
                        hits[k].setdefault(value, (i, sentence))
    if unsafe or any(len(h) != 1 for h in hits):
        return empty
    chosen = [next(iter(h.values())) for h in hits]
    if chosen[0] == chosen[1]:
        return empty
    bindings = [{"text": s, "evidence": [i]} for i, s in chosen]
    return {"answer": "; ".join(b["text"] for b in bindings),
            "evidence": sorted({i for i, _ in chosen}), "bindings": bindings,
            "tokens": 0, "countTrace": empty["countTrace"]}
