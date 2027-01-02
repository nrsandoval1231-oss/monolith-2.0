"""Scope negative evidence before running the checked focus reader.

Only a single explicit negative event with a demonstrably distinct named
actor, named object, or exact requested date may be omitted from matching.
Input indices and all retained source text remain unchanged.
"""
import re

from calendar_projection import _project_sentence
from event_boundary import _variants
from event_slots import _events
from focus_reader import _clean, read_focus
from slot_align import _requests
from switch_reader import _refused, _REFERENCE

_SENTENCES = re.compile(r"(?<=[.!?])\s+")
_NEGATION = re.compile(r"\b(?:did|does|do|has|have|had)\s+not\s+|\bnever\s+", re.I)
_NAMED = re.compile(r"^[A-Z][a-z]+(?:\s+[A-Z][a-z]+)*$")
_GENERIC = {"the", "a", "an", "this", "that", "it", "he", "she", "they"}


def _named_phrase(phrase, text):
    if not phrase or any(w in _GENERIC for w in phrase):
        return False
    pattern = r"\b" + r"\s+".join(re.escape(w) for w in phrase) + r"\b"
    match = re.search(pattern, text, re.I)
    return bool(match and _NAMED.fullmatch(match.group()))


def _distinct_event_scope(left, right, question, source):
    # A shared lowercase descriptor can follow distinct capitalized names,
    # as in "Harbor forum" and "Cedar forum". Require the same preposition
    # and descriptor, with explicit capitalization in the original text.
    if len(left) < 3 or len(right) < 3 or left[0] != right[0]:
        return False
    if left[0] not in {"at", "in", "on", "during"} or left[2:] != right[2:]:
        return False
    if left[1] == right[1]:
        return False
    def named_head(word, text):
        m = re.search(r"\b" + re.escape(word) + r"\b", text, re.I)
        return bool(m and re.fullmatch(r"[A-Z][a-z]+", m.group())
                    and word not in _GENERIC)
    return named_head(left[1], question) and named_head(right[1], source)


def _compatible(variant, event, question, source):
    role, actor, verb, obj, date, _ = variant
    v, a, o, d, _, _, _ = event
    if v != verb:
        return False
    # Different names give positive evidence of a different role holder.
    # An unrecognized description or pronoun cannot establish disjointness.
    if actor and a != actor and _named_phrase(actor, question) and _named_phrase(a, source):
        return False
    if obj and o:
        for j in range(len(o)):
            if _distinct_event_scope(obj, o[j:], question, source):
                return False
    if obj and o != obj:
        if role == "object":
            if len(o) <= len(obj) or o[-len(obj):] != obj:
                return True  # Unresolved object scope, so keep the denial.
        elif _named_phrase(obj, question) and _named_phrase(o, source):
            return False
        # Even when the requested object suffix matches, check the date.
    if date and d:
        actual = d.casefold()
        if actual != date and not (date.isdigit() and actual.endswith(date)):
            return False
    return True


def _unrelated(text, question, variants):
    variants = [[v for v in group if not v[1] or _named_phrase(v[1], question)]
                for group in variants]
    if not all(variants):
        return False
    sentences = _SENTENCES.split(text.strip())
    if len(sentences) != 1 or not _NEGATION.search(text):
        return False
    # Parse a temporary affirmative solely to identify event arguments.
    # The projected statement is never presented as evidence.
    try:
        sanitized = _project_sentence(_NEGATION.sub("", sentences[0], count=1), True, True)
    except ValueError:
        return False
    verbs = {v[2] for group in variants for v in group}
    events = list(_events([{"text": sanitized}], verbs))
    if not events:
        return False
    # Every plausible matching predicate must be incompatible with every
    # requested frame. Unknown or potentially relevant events stay visible.
    return not any(_compatible(v, event, question, sanitized)
                   for group in variants for v in group for event in events)


def read_venue(question, lines):
    query = _clean(question)
    _, parts = _requests(query)
    try:
        variants = [[v for v in _variants(_project_sentence(p, False, True))
                     if not v[1] or _named_phrase(v[1], query)] for p in parts]
    except ValueError:
        variants = []
    scoped = list(lines)
    if variants and all(variants):
        for i, line in enumerate(lines):
            text = line.get("text", "")
            if not isinstance(text, str):
                continue
            # Keep demonstrative follow-ups visible to the original reader.
            following = lines[i + 1].get("text", "") if i + 1 < len(lines) else ""
            if isinstance(following, str) and _REFERENCE.match(following.strip()):
                continue
            if _unrelated(text, query, variants):
                scoped[i] = dict(line, text="")
    result = read_focus(question, scoped, clean=True, check=True)
    if result.get("answer") and _refused(query, lines, result):
        return {"answer": None, "evidence": [], "tokens": result.get("tokens", 0),
                "countTrace": result["countTrace"]}
    return result
