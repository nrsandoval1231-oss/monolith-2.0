"""Conservative proof paths between explicitly named entities."""
from itertools import permutations
import re

from date_reader import _YEAR
from date_roles import event_years
from evidence_graph import _content, _role_score, _UNCERTAIN
from open_frames import _open_atoms
from request_frames import split_requests

_NAME = re.compile(r"\b[A-Z][a-zA-Z0-9_-]*\b")
_SKIP = set("what who when where which why how give list name identify provide tell for "
            "about regarding concerning the a an in on at during under by from of "
            "is are was were do does did can could will would has have had should".split())
_LINK = re.compile(r"^\s*([A-Z][\w-]*)\s+(?:is also known as|also known as|"
                   r"is called|was also known as|aka)\s+([A-Z][\w-]*)[.!]?\s*$")
_BAD_LINK = re.compile(r"^\s*([A-Z][\w-]*)\s+(?:is not|was not|might be|may be|"
                       r"could be|is perhaps|is possibly|is no longer|isn't|wasn't)\s+"
                       r"(?:(?:also )?known as\s+|called\s+)?"
                       r"([A-Z][\w-]*)[.!]?\s*$")
_ATTR = r"leader|count|budget|capacity|cost|price|owner|status|duration|location|start date|end date"
_PAIR = re.compile(rf"^(?:give|list|provide|identify)\s+(?:the\s+)?({_ATTR})\s+and\s+"
                   rf"(?:the\s+)?({_ATTR})(?:\s+(.+))?$", re.I)


def _requests(question):
    """Keep shared scope outside each independently scored requested attribute."""
    parts = split_requests(question)
    if len(parts) == 2:
        return parts
    body = re.sub(r"^(?:for|regarding|about|concerning)\s+[^,?]+,\s*", "",
                  question.strip(), flags=re.I).rstrip("?.!")
    match = _PAIR.fullmatch(body)
    if match and match[1].casefold() != match[2].casefold():
        tail = " " + match[3] if match[3] else ""
        return [match[1] + tail, match[2] + tail]
    return [body] if body else []


def _anchors(question):
    return tuple(dict.fromkeys(m[0].casefold() for m in _NAME.finditer(question)
                               if m[0].casefold() not in _SKIP))


def _identity_graph(lines):
    edges, banned, targets, incoming, declarations = {}, set(), {}, {}, set()
    for i, line in enumerate(lines):
        bad = _BAD_LINK.fullmatch(line["text"])
        if bad:
            banned.update(w.casefold() for w in bad.groups())
            declarations.add(i)
            continue
        match = _LINK.fullmatch(line["text"])
        if not match:
            continue
        a, b = (w.casefold() for w in match.groups())
        declarations.add(i)
        if a == b:
            continue
        targets.setdefault(a, set()).add(b)
        incoming.setdefault(b, set()).add(a)
        edges.setdefault(a, []).append((b, i))
        edges.setdefault(b, []).append((a, i))
    banned.update(a for a, values in targets.items() if len(values) > 1)
    banned.update(b for b, values in incoming.items() if len(values) > 1)
    return edges, banned, declarations


def _path(start, finish, edges, banned):
    """Return a unique shortest explicit proof, with a bounded search depth."""
    if start in banned or finish in banned:
        return None
    if start == finish:
        return set()
    frontier = [(start, (), frozenset({start}))]
    for _ in range(3):
        following, found = [], []
        for node, proof, visited in frontier:
            for neighbor, index in edges.get(node, ()):
                if neighbor in visited or neighbor in banned:
                    continue
                path = proof + (index,)
                if neighbor == finish:
                    found.append(frozenset(path))
                else:
                    following.append((neighbor, path, visited | {neighbor}))
        if found:
            unique = set(found)
            return set(next(iter(unique))) if len(unique) == 1 else None
        frontier = following
    return None


def _proof(names, text, graph):
    edges, banned, _ = graph
    words = {m[0].casefold() for m in _NAME.finditer(text)}
    proof = set()
    for name in names:
        matches = [_path(name, word, edges, banned) for word in words]
        matches = [p for p in matches if p is not None]
        if not matches:
            return None
        best = min(matches, key=len)
        if any(len(p) == len(best) and p != best for p in matches):
            return None
        proof.update(best)
    return proof


def read_path(question, lines, *, parser=None):
    """Bind requested attributes to distinct claims with explicit identity proofs."""
    names = _anchors(question)
    requested = (parser or _requests)(question)
    count = len(requested)
    empty = {"answer": None, "evidence": [], "tokens": 0,
             "countTrace": {"count": count or 1, "tokens": 0, "invalid": False}}
    if not names or count not in (1, 2):
        return empty
    graph = _identity_graph(lines)
    atoms, origins = _open_atoms(lines)
    contexts = [_content(role) for role in requested]
    common = set.intersection(*contexts) if count > 1 else set()
    years = set(_YEAR.findall(question))
    options = []
    for role, context in zip(requested, contexts):
        role_years = set(_YEAR.findall(role)) or (years if len(years) == 1 else set())
        candidates = {}
        for i, atom in enumerate(atoms):
            text = atom["text"]
            if origins[i] in graph[2] or _UNCERTAIN.search(text):
                continue
            proof = _proof(names, text, graph)
            if proof is None or not common <= _content(text):
                continue
            if role_years and not role_years <= set(event_years(text)):
                continue
            score = _role_score(role, text, context - common, set())
            if score > 0:
                candidates[i] = (score, proof)
        options.append(candidates)
    ranked = [(sum(options[j][i][0] for j, i in enumerate(indices)), indices)
              for indices in permutations(range(len(atoms)), count)
              if all(i in options[j] for j, i in enumerate(indices))]
    ranked.sort(key=lambda x: (-x[0], x[1]))
    if not ranked or (len(ranked) > 1 and ranked[0][0] - ranked[1][0] < .15):
        return empty
    bindings = []
    for j, i in enumerate(ranked[0][1]):
        bindings.append({"text": atoms[i]["text"],
                         "evidence": sorted({origins[i]} | options[j][i][1])})
    return {**empty, "answer": "; ".join(b["text"] for b in bindings),
            "evidence": sorted({i for b in bindings for i in b["evidence"]}),
            "bindings": bindings}
