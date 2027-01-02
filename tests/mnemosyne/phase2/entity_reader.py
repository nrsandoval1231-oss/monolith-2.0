"""Experimental entity-first reader with explicitly evidenced aliases."""
from itertools import permutations
import re

from date_reader import _YEAR
from date_roles import event_years
from evidence_graph import _content, _role_score, _UNCERTAIN
from open_frames import _open_atoms
from role_spans import roles

_NAME = re.compile(r"\b[A-Z][a-zA-Z0-9_-]*\b")
_SKIP = set("what who when where which why how give list name identify provide tell for "
            "about regarding concerning the a an in on at during under by from of "
            "is are was were do does did can could will would has have had should".split())
_ALIAS = re.compile(r"\b([A-Z][\w-]*)\s*(?:,?\s+(?:also known as|is also known as|"
                    r"was also known as|aka|is called)\s+|\s*\(\s*(?:aka|also known as)\s+)"
                    r"([A-Z][\w-]*)\b")


def _entities(question):
    """Extract named anchors from the request without observing evidence."""
    return tuple(dict.fromkeys(m.group().casefold() for m in _NAME.finditer(question)
                               if m.group().casefold() not in _SKIP))


def _aliases(lines):
    links = {}
    for i, line in enumerate(lines):
        for match in _ALIAS.finditer(line["text"]):
            a, b = (v.casefold() for v in match.groups())
            links.setdefault(a, []).append((b, i))
            links.setdefault(b, []).append((a, i))
    return links


def _match_entities(names, text, links):
    words = {m.group().casefold() for m in _NAME.finditer(text)}
    proof = set()
    for name in names:
        if name in words:
            continue
        matches = [(alias, index) for alias, index in links.get(name, ()) if alias in words]
        if len({alias for alias, _ in matches}) != 1:
            return None
        proof.add(min(index for _, index in matches))
    return proof


def read_entity(question, lines):
    """Assign each requested role to a distinct literal, attributed source."""
    names = _entities(question)
    requested = roles(question)
    count = len(requested)
    empty = {"answer": None, "evidence": [], "tokens": 0,
             "countTrace": {"count": count or 1, "tokens": 0, "invalid": False}}
    if not names or count not in (1, 2):
        return empty
    links = _aliases(lines)
    atoms, origins = _open_atoms(lines)
    contexts = [_content(role) for role in requested]
    common = set.intersection(*contexts) if count > 1 else set()
    years = set(_YEAR.findall(question))
    options = []
    for role, context in zip(requested, contexts):
        role_years = set(_YEAR.findall(role)) or (years if len(years) == 1 else set())
        scores = {}
        for i, atom in enumerate(atoms):
            text = atom["text"]
            proof = _match_entities(names, text, links)
            if proof is None or _UNCERTAIN.search(text) or not common <= _content(text):
                continue
            if role_years and not role_years <= set(event_years(text)):
                continue
            score = _role_score(role, text, context - common, set())
            if score > 0:
                scores[i] = (score, proof)
        options.append(scores)
    ranked = [(sum(options[j][i][0] for j, i in enumerate(indices)), indices)
              for indices in permutations(range(len(atoms)), count)
              if all(i in options[j] for j, i in enumerate(indices))]
    ranked.sort(key=lambda item: (-item[0], item[1]))
    if not ranked or (len(ranked) > 1 and ranked[0][0] - ranked[1][0] < .15):
        return empty
    chosen = ranked[0][1]
    bindings = []
    for j, i in enumerate(chosen):
        citations = sorted({origins[i]} | options[j][i][1])
        bindings.append({"text": atoms[i]["text"], "evidence": citations})
    return {**empty, "answer": "; ".join(b["text"] for b in bindings),
            "evidence": sorted({i for b in bindings for i in b["evidence"]}),
            "bindings": bindings}
