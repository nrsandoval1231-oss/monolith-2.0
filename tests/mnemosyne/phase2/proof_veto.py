"""Independent checks on literal facts and their cited identity proofs."""
from collections import deque
from datetime import date
from itertools import combinations
import re

_NAME = re.compile(r"\b[A-Z][\w-]*\b")
_FRAME = frozenset(
    "for what who when where which why how give list tell name identify provide "
    "about regarding concerning please the a an in on at during under by from "
    "of is are was were do does did can could will would has have had should "
    "correction update the actually note earlier later previously".split()
)
_POSITIVE = re.compile(
    r"\b(?:also known as|also called|also named|is called|aka|"
    r"alternate name for|another name for|names for the same|"
    r"identity\b.*\bconfirmed(?: again)?|identity\b.*\brestored)\b", re.I
)
_NEGATIVE = re.compile(
    r"\b(?:not|never|different|distinct|unrelated|withdrawn|withdrew|"
    r"retracted|revoked|rescinded|invalidated|invalid|incorrect|mistaken|false|denied|denies|"
    r"disputed|uncertain|might|perhaps|possibly|alleged|speculated|"
    r"unconfirmed|unproven|cannot|isn't|wasn't)\b", re.I
)


def _names(text):
    return {m.group().casefold() for m in _NAME.finditer(text)
            if m.group().casefold() not in _FRAME}


def _words(text):
    return {w.casefold() for w in re.findall(r"\b[\w-]+\b", text)}


def _day(line):
    try:
        return date.fromisoformat(line.get("date", "")[:10])
    except (TypeError, ValueError):
        return None


def _literal(text, source):
    return " ".join(text.split()).casefold() in " ".join(source.split()).casefold()


def _active(pair, index, lines):
    """Require a cited affirmative later than every conflicting statement."""
    positive_day = _day(lines[index])
    for other in lines:
        text = other["text"]
        if pair <= _words(text) and _NEGATIVE.search(text):
            negative_day = _day(other)
            if positive_day is None or negative_day is None or positive_day <= negative_day:
                return False
    return True


def _connected(start, words, edges):
    if start in words:
        return True
    seen, queue = {start}, deque([start])
    while queue:
        node = queue.popleft()
        for neighbor in edges.get(node, ()):
            if neighbor in words:
                return True
            if neighbor not in seen:
                seen.add(neighbor)
                queue.append(neighbor)
    return False


def validate_proof(question, lines, result):
    """Return the original answer only when every binding has a literal proof."""
    if not result.get("answer"):
        return result

    def abstain():
        return {"answer": None, "evidence": [], "tokens": result.get("tokens", 0),
                "countTrace": result["countTrace"]}

    anchors = _names(question)
    evidence = result.get("evidence", [])
    if not anchors or not evidence or any(type(i) is not int or not 0 <= i < len(lines)
                                          for i in evidence):
        return abstain()
    bindings = result.get("bindings")
    if bindings is None:
        bindings = [{"text": result["answer"], "evidence": evidence}]
    if not bindings or "; ".join(b.get("text", "") for b in bindings) != result["answer"]:
        return abstain()
    used = set()
    for binding in bindings:
        text = binding.get("text", "")
        cited = binding.get("evidence", [])
        if (not text or not cited or any(type(i) is not int or i not in evidence for i in cited)):
            return abstain()
        fact_indices = [i for i in cited if _literal(text, lines[i]["text"])]
        if not fact_indices:
            return abstain()
        edges, links = {}, []
        for i in cited:
            used.add(i)
            if i in fact_indices:
                continue
            source = lines[i]["text"]
            if not _POSITIVE.search(source) or _NEGATIVE.search(source):
                return abstain()
            names = _names(source)
            # A declaration must identify exactly two entities. Extra named
            # entities make the proposed edge ambiguous.
            if len(names) != 2:
                return abstain()
            pair = frozenset(names)
            if not _active(pair, i, lines):
                return abstain()
            a, b = names
            edges.setdefault(a, set()).add(b)
            edges.setdefault(b, set()).add(a)
            links.append((a, b))
        if not all(_connected(anchor, _words(text), edges) for anchor in anchors):
            return abstain()
        for a, b in links:
            reduced = {node: set(neighbors) for node, neighbors in edges.items()}
            reduced[a].discard(b)
            reduced[b].discard(a)
            if all(_connected(anchor, _words(text), reduced) for anchor in anchors):
                return abstain()
    if used != set(evidence):
        return abstain()
    return result
