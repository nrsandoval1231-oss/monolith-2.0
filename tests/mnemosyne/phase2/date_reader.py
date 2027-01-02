"""Deterministic assignment of literal source clauses to dated requests."""
from itertools import permutations
import re

from fact_reader import _claim_key
from open_frames import _open_atoms, _tokens

_YEAR = re.compile(r"\b(?:19|20)\d{2}\b")
_STOP = set("who what when where which how why tell give provide identify name list for about regarding".split())
_STOP = set(_tokens(" ".join(_STOP)))
_MIN_AFFINITY = 0.5
_MIN_MARGIN = 0.12


def _context(text):
    return {word for word in _tokens(text)
            if word not in _STOP and not _YEAR.fullmatch(word)}


def read_date(mode, question, lines, requests_fn=None, affinity_fn=None,
              conflicts_fn=None, event_years_fn=None):
    """Select a unique supported assignment, preserving literal source spans."""
    if mode not in ("dateblind", "dateaware"):
        raise ValueError("unknown date reader mode")
    if requests_fn is None or affinity_fn is None:
        from role_assignment import requests, affinity
        requests_fn = requests_fn or requests
        affinity_fn = affinity_fn or affinity
    if mode == "dateaware" and (conflicts_fn is None or event_years_fn is None):
        from date_roles import conflicts, event_years
        conflicts_fn = conflicts_fn or conflicts
        event_years_fn = event_years_fn or event_years

    parts = requests_fn(question)
    count = len(parts)
    empty = {"answer": None, "evidence": [], "tokens": 0,
             "countTrace": {"count": count, "tokens": 0, "invalid": False}}
    if count not in (1, 2):
        return empty
    atoms, origins = _open_atoms(lines)
    # Repeated literal copies are a single claim with the earliest source.
    unique = {}
    for i, atom in enumerate(atoms):
        unique.setdefault(_claim_key(atom["text"]), i)
    indices = list(unique.values())
    contexts = [_context(part) for part in parts]
    shared = set.intersection(*contexts) if count == 2 else set()
    question_years = set(_YEAR.findall(question))
    options = []
    for part in parts:
        requested_years = set(_YEAR.findall(part))
        if not requested_years and len(question_years) == 1:
            requested_years = question_years
        scores = {}
        for i in indices:
            claim = atoms[i]["text"]
            if shared and not shared <= _context(claim):
                continue
            if mode == "dateaware":
                if conflicts_fn(part, claim):
                    continue
                if requested_years and not requested_years <= set(event_years_fn(claim)):
                    continue
            score = affinity_fn(part, claim)
            if score >= _MIN_AFFINITY:
                scores[i] = score
        options.append(scores)
    ranked = []
    for assignment in permutations(indices, count):
        if all(i in scores for i, scores in zip(assignment, options)):
            ranked.append((sum(scores[i] for i, scores in zip(assignment, options)), assignment))
    ranked.sort(key=lambda item: (-item[0], item[1]))
    if not ranked or (len(ranked) > 1 and ranked[0][0] - ranked[1][0] < _MIN_MARGIN):
        return empty
    chosen = ranked[0][1]
    texts = [atoms[i]["text"] for i in chosen]
    return {**empty, "answer": "; ".join(texts),
            "evidence": sorted({origins[i] for i in chosen}),
            "bindings": [{"text": atoms[i]["text"], "evidence": [origins[i]]} for i in chosen]}
