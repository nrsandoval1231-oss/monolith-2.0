"""Contrastive verification of two source-bound requests."""
from itertools import permutations
import re

from date_reader import _context, _YEAR, read_date
from fact_reader import _claim_key
from open_frames import _open_atoms, _frame, _matches, _tokens

_UNCERTAIN = re.compile(r"\b(?:maybe|perhaps|possibly|might|may|unclear|unknown|unconfirmed|allegedly|rumou?red|not|never)\b", re.I)
_NUMBER = re.compile(r"\b(?:\d+(?:[.,]\d+)?|zero|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|twenty|hundred|thousand|million|billion)\b", re.I)
_NUM_ROLE = re.compile(r"\b(?:how many|how much|budget|capacity|cost|price|weight|height|width|length|duration|total|amount|quantity|revenue|population|percentage|rate)\b", re.I)
_NAME = re.compile(r"\b[A-Z][a-z]+(?:\s+[A-Z][a-z]+)*\b")
_QUESTION_WORDS = set("Who What When Where Which How Why For About Regarding".split())


def _names(text):
    return {word.casefold() for m in _NAME.finditer(text)
            for word in m.group().split() if word not in _QUESTION_WORDS}


def read_contrast(question, lines, requests_fn=None, affinity_fn=None,
                  conflicts_fn=None, event_years_fn=None):
    if requests_fn is None:
        from parallel_slots import requests
        requests_fn = requests
    if affinity_fn is None:
        from role_assignment import affinity
        affinity_fn = affinity
    if conflicts_fn is None or event_years_fn is None:
        from date_roles import conflicts, event_years
        conflicts_fn = conflicts_fn or conflicts
        event_years_fn = event_years_fn or event_years
    parts = requests_fn(question)
    if len(parts) == 1:
        return read_date("dateaware", question, lines, requests_fn=requests_fn,
                         affinity_fn=affinity_fn, conflicts_fn=conflicts_fn,
                         event_years_fn=event_years_fn)
    empty = {"answer": None, "evidence": [], "tokens": 0,
             "countTrace": {"count": len(parts), "tokens": 0, "invalid": False}}
    if len(parts) != 2:
        return empty
    atoms, origins = _open_atoms(lines)
    unique = {}
    for i, atom in enumerate(atoms):
        unique.setdefault(_claim_key(atom["text"]), i)
    indices = list(unique.values())
    contexts = [_context(p) for p in parts]
    shared = contexts[0] & contexts[1]
    years = set(_YEAR.findall(question))
    options = []
    for part, context in zip(parts, contexts):
        role = context - shared
        requested_years = set(_YEAR.findall(part)) or (years if len(years) == 1 else set())
        wh = re.match(r"\s*(who|when|where)\b", re.sub(
            r"^(?:for|about|regarding)\s+[^,]+,\s*", "", part, flags=re.I), re.I)
        scores = {}
        for i in indices:
            claim = atoms[i]["text"]
            if _UNCERTAIN.search(claim) or conflicts_fn(part, claim):
                continue
            if requested_years and not requested_years <= set(event_years_fn(claim)):
                continue
            claim_context = _context(claim)
            if not shared <= claim_context or not _names(part) <= _names(claim):
                continue
            # A role must add evidence beyond the common subject and event.
            role_hits = role & claim_context
            if role and not role_hits:
                continue
            if not role and not wh:
                continue
            if _NUM_ROLE.search(part) and not _NUMBER.search(_YEAR.sub("", claim)):
                continue
            if wh and not _matches(_frame(part), claim):
                continue
            score = affinity_fn(part, claim)
            if score < .5:
                continue
            scores[i] = score + (len(role_hits) / len(role) if role else 0)
        options.append(scores)
    ranked = [(options[0][a] + options[1][b], a, b)
              for a, b in permutations(indices, 2)
              if a in options[0] and b in options[1]]
    ranked.sort(reverse=True)
    if not ranked or (len(ranked) > 1 and ranked[0][0] - ranked[1][0] < .15):
        return empty
    _, a, b = ranked[0]
    chosen = [a, b]
    texts = [atoms[i]["text"] for i in chosen]
    return {**empty, "answer": "; ".join(texts),
            "evidence": sorted({origins[i] for i in chosen}),
            "bindings": [{"text": atoms[i]["text"], "evidence": [origins[i]]} for i in chosen]}
