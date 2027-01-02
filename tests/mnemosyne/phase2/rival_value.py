"""Check affirmative fallback bindings for independently stated rival values."""
import re

from verb_frame import _verbs, _bases, _questions

_WORD = re.compile(r"[\w]+(?:['’][\w]+)?")
_NEG = re.compile(r"\b(?:not|never|no)\b|n['’]t\b", re.I)
_UNCERTAIN = re.compile(
    r"\b(?:might|may|could|would|should|will|perhaps|possibly|allegedly|"
    r"reportedly|approximately|estimated|proposed|planned|if|unless|"
    r"unconfirmed|retracted|withdrawn|false|disputed)\b", re.I)
_AUX = {"was", "were", "is", "are", "been", "be", "has", "had", "have"}
_SKIP = {"the", "a", "an", "did", "does", "do", "not", "never", "no"}
_PREP = {"in", "on", "at", "during", "by", "from", "near", "inside", "under", "beside"}
_TIME = re.compile(r"\b(?:\d{4}|\d{1,2}|monday|tuesday|wednesday|thursday|friday|saturday|sunday|"
                   r"january|february|march|april|may|june|july|august|september|october|november|december|"
                   r"noon|dusk|dawn|sunset|sunrise|morning|afternoon|evening)\b", re.I)


def _tokens(s):
    return [w.casefold() for w in _WORD.findall(s) if w.casefold() not in _SKIP]


def _sentences(lines):
    for i, line in enumerate(lines):
        text = line.get("text", "")
        if isinstance(text, str):
            for sentence in re.split(r"(?<=[.!?])\s+", text.strip()):
                if sentence:
                    yield i, sentence


def _events(sentence, base):
    """Extract directed arguments around the requested predicate."""
    words = _tokens(sentence)
    for i, word in enumerate(words):
        if word not in _verbs(base) or i == 0:
            continue
        left, right = words[:i], words[i + 1:]
        if left and left[-1] in _AUX:
            if "by" in right:
                j = right.index("by")
                yield right[j + 1:], left[:-1], right[:j]
            elif not right or right[0] in _PREP:
                yield [], left[:-1], right
        elif right:
            j = next((k for k in range(1, len(right)) if right[k] in _PREP), len(right))
            yield left, right[:j], right[j:]


def _value(query, base, event):
    # Normalize the value separately from the fixed arguments.
    actor, obj, adjunct = event
    kind = query[0]
    q = [w for w in query[1:] if w not in _SKIP and w not in _AUX]
    for i, word in enumerate(q):
        if word not in _verbs(base):
            continue
        before, after = q[:i], q[i + 1:]
        if kind == "who" and not before and after == obj + adjunct and actor:
            return tuple(obj + adjunct), tuple(actor)
        if kind == "who" and before == obj and after == ["by"] and actor:
            return tuple(obj + adjunct), tuple(actor)
        if kind == "what" and before == actor and actor and (not after or after == adjunct) and obj:
            return tuple(actor + adjunct), tuple(obj)
        if kind in {"where", "when"} and adjunct:
            if bool(_TIME.search(" ".join(adjunct))) != (kind == "when"):
                continue
            if before == actor and actor and after == obj:
                return tuple(actor + obj), tuple(adjunct[1:])
            if before == obj and not after and (not actor or any(w in _AUX for w in query[1:])):
                return tuple(obj), tuple(adjunct[1:])
    return None


def conflicts(question, lines, result):
    """Veto only positively identified competing values or explicit denials."""
    bindings = result.get("bindings", [])
    queries = _questions(question)
    if not result.get("answer") or not bindings or len(queries) != len(bindings):
        return False
    bases = _bases(queries)
    atoms = list(_sentences(lines))
    for query, binding in zip(queries, bindings):
        text = binding.get("text", "")
        if not isinstance(text, str):
            continue
        # An explicit reference to the immediately preceding assertion can
        # contradict its value even when the predicate is omitted.
        for n, (_, sentence) in enumerate(atoms):
            if not n or _tokens(atoms[n - 1][1]) != _tokens(text):
                continue
            if re.fullmatch(r"(?:the\s+)?(?:author|source|witness)\s+(?:explicitly\s+)?"
                            r"(?:denied|disputed|retracted)\s+that\s+(?:same\s+)?"
                            r"(?:detail|claim|statement)[.!]?", sentence, re.I):
                return True
            report = re.fullmatch(
                r"(?:the\s+|a\s+)?(?:second|another|different)\s+(?:record|report|source)"
                r"\s+(?:gives|lists|states)\s+(.+?)\s+for\s+that\s+same\s+detail[.!]?",
                sentence, re.I)
            if report and not _UNCERTAIN.search(sentence):
                # Only compare after the preceding assertion has been
                # identified as an answer to this particular question.
                for base in bases:
                    for event in _events(text, base):
                        target = _value(query, base, event)
                        if target and target[1] and tuple(_tokens(report[1])) != target[1]:
                            return True
        for base in bases:
            selected = [_value(query, base, event) for event in _events(text, base)]
            for target in (v for v in selected if v and v[1]):
                fixed, value = target
                for _, sentence in atoms:
                    sentence = re.sub(r"^.*?\b(?:record|report|source|witness)\s+(?:states|says|reports|confirms)\s+that\s+", "", sentence, flags=re.I)
                    if _UNCERTAIN.search(sentence):
                        continue
                    if re.search(r"[,;:?]|\b(?:and|but|although|or)\b", sentence, re.I):
                        continue
                    denied = bool(_NEG.search(sentence))
                    for event in _events(sentence, base):
                        actor, obj, adjunct = event
                        if (denied and query[0] == "who" and not actor
                                and tuple(obj + adjunct) == fixed):
                            return True
                        candidate = _value(query, base, event)
                        if not candidate or candidate[0] != fixed or not candidate[1]:
                            continue
                        if (denied and candidate[1] == value or
                                not denied and candidate[1] != value):
                            return True
    return False
