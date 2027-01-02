"""Conservative, offline relation matching over literal eligible claims."""
import re

from count_reader import _syntax_count
from fact_reader import _atomic_lines, _claim_key


# Explicit inflections avoid treating unrelated words as a shared predicate.
_FORMS = (
    ("own", "owns", "owned"), ("manage", "manages", "managed"),
    ("lead", "leads", "led"), ("approve", "approves", "approved"),
    ("start", "starts", "started"), ("end", "ends", "ended"),
    ("begin", "begins", "began"), ("finish", "finishes", "finished"),
    ("deliver", "delivers", "delivered"), ("require", "requires", "required"),
    ("report", "reports", "reported"), ("cost", "costs", "cost"),
    ("choose", "chooses", "chose"), ("assign", "assigns", "assigned"),
    ("review", "reviews", "reviewed"), ("run", "runs", "ran"),
    ("is", "are", "was", "were", "be"),
)
_VERBS = {form: set(forms) for forms in _FORMS for form in forms}
_NEGATIVE = re.compile(r"\b(?:not|never|no|neither|nor|cannot|can't|didn't|doesn't|isn't|wasn't|might|could|would|if|perhaps|maybe|formerly|instead|correction)\b", re.I)


def _words(text):
    return re.findall(r"[\w]+(?:['’-][\w]+)*", text.casefold())


def _parse(question):
    q = _words(question)
    if len(q) < 3 or _NEGATIVE.search(question):
        return None
    wh = q[0]
    if wh not in {"who", "what", "when", "where"}:
        return None
    if q[1] in {"does", "do", "did"}:
        # The first recognized verb after the auxiliary separates subject and predicate.
        for i in range(3, len(q)):
            if q[i] in _VERBS:
                return ("object", wh, q[2:i], _VERBS[q[i]], q[i+1:])
        return None
    if q[1] in _FORMS[-1]:
        return ("object", wh, q[2:], _VERBS[q[1]], [])
    if wh == "who" and q[1] in _VERBS:
        return ("subject", wh, [], _VERBS[q[1]], q[2:])
    return None


_TIME = set("monday tuesday wednesday thursday friday saturday sunday january february march april may june july august september october november december today tomorrow yesterday".split())


def _time_word(word):
    return word in _TIME or word[0].isdigit()


def _matches(frame, text):
    if not frame or _NEGATIVE.search(text) or "?" in text:
        return False
    role, wh, subject, verbs, tail = frame
    words = _words(text)
    for i in range(1, len(words)):
        if words[i] not in verbs:
            continue
        left, right = words[:i], words[i+1:]
        if not right:
            continue
        if role == "subject":
            if right == tail:
                return True
        elif left == subject:
            if tail and right[:len(tail)] != tail:
                continue
            remainder = right[len(tail):]
            if not remainder:
                continue
            if wh == "when":
                temporal = _time_word(remainder[0]) or (
                    len(remainder) > 1 and remainder[0] in {"on", "in", "at", "by", "before", "after", "next"}
                    and _time_word(remainder[1]))
                if not temporal:
                    continue
            if wh == "where":
                if (len(remainder) < 2 or remainder[0] not in {"in", "at", "near", "inside", "outside", "on"}
                        or _time_word(remainder[1]) or (len(remainder) > 2 and _time_word(remainder[2]))):
                    continue
            if wh in {"what", "who", "when", "where"}:
                return True
    return False


def _negative_match(frame, text):
    if not re.search(r"\b(?:not|never|cannot|can't|didn't|doesn't|isn't|wasn't)\b", text, re.I):
        return False
    # Treat a matching negated assertion as a conflict, never as evidence.
    positive = re.sub(r"\b(?:does|do|did)\s+not\s+", "", text, flags=re.I)
    positive = re.sub(r"\b(?:not|never)\s+", "", positive, flags=re.I)
    positive = re.sub(r"\b(?:doesn't|didn't|cannot|can't)\s+", "", positive, flags=re.I)
    positive = re.sub(r"\bisn't\b", "is", positive, flags=re.I)
    positive = re.sub(r"\bwasn't\b", "was", positive, flags=re.I)
    return _matches(frame, positive)


def read_relation(mode, question, lines, split_fn=None):
    if mode not in {"relation", "relfixed"}:
        raise ValueError("unknown relation reader mode")
    if split_fn is None:
        from request_frames import split_requests
        split_fn = split_requests
    parts = split_fn(question)
    if not isinstance(parts, list) or not 1 <= len(parts) <= 2 or not all(isinstance(p, str) and p.strip() for p in parts):
        parts = []
    count = len(parts) if parts else 1
    if mode == "relfixed":
        count = _syntax_count(question)
        if len(parts) != count:
            parts = [question] if count == 1 else []
    trace = {"count": count, "tokens": 0, "invalid": False}
    empty = {"answer": None, "evidence": [], "tokens": 0, "countTrace": trace}
    if not parts:
        return empty
    atoms, origins = _atomic_lines(lines)
    chosen = []
    for part in parts:
        frame = _parse(part)
        if any(_negative_match(frame, atom["text"]) for atom in atoms):
            return empty
        matches = {}
        for i, atom in enumerate(atoms):
            if _matches(frame, atom["text"]):
                matches.setdefault(_claim_key(atom["text"]), i)
        # Different explicit answers remain ambiguous, even across passages.
        if len(matches) != 1:
            return empty
        chosen.append(next(iter(matches.values())))
    texts = [atoms[i]["text"] for i in chosen]
    if len({_claim_key(t) for t in texts}) != len(texts):
        return empty
    bindings = [{"text": atoms[i]["text"], "evidence": [origins[i]]} for i in chosen]
    return {**empty, "answer": "; ".join(texts),
            "evidence": sorted({origins[i] for i in chosen}), "bindings": bindings}
