"""Deterministic, all-or-nothing composition of independently routed requests."""
import re

from measure_reader import read_measure
from switch_control import read_control
from slot_align import _requests
from measure_guard import _QUALIFIED, _REFERENCE, _related, _canonical

_INTRO = re.compile(
    r"^(?:(?:please\s+)?(?:tell me|show me|let me know)|"
    r"(?:can|could|would) you (?:please )?(?:tell me|show me)|"
    r"I (?:want|need) to know)\s+(?=(?:who|whom|what|when|where|which|how)\b)", re.I)
_WH = r"(?:who|whom|what|when|where|which|how)\b"
_BOUNDARY = re.compile(rf"\?\s*(?={_WH}|(?:please\s+)?tell me\b)|"
                       rf"\s*(?:;|\s+and\s+)\s*(?={_WH})", re.I)
_SENTENCE = re.compile(r"(?<=[.!?])\s+")


def _parts(question):
    body = _INTRO.sub("", question.strip())
    pieces = _BOUNDARY.split(body)
    parts = []
    for piece in pieces:
        piece = _INTRO.sub("", piece.strip()).strip()
        if piece:
            parts.append(piece.rstrip(" ?;") + "?")
    return parts


def _claim(reply, lines):
    """Extract one complete, cited sentence or reject a malformed result."""
    if not reply.get("answer"):
        return None
    trace = reply.get("countTrace", {})
    if trace.get("count") != 1 or trace.get("invalid") or reply.get("tokens", 0) != 0:
        return False
    evidence = reply.get("evidence", [])
    if (len(evidence) != 1 or type(evidence[0]) is not int
            or not 0 <= evidence[0] < len(lines)):
        return False
    text = reply["answer"]
    bindings = reply.get("bindings")
    if bindings is not None and bindings != [{"text": text, "evidence": evidence}]:
        return False
    source = lines[evidence[0]].get("text", "")
    if not isinstance(source, str) or text not in _SENTENCE.split(source.strip()):
        return False
    return {"text": text, "evidence": evidence}


def _conflicted(claim, lines):
    text = claim["text"]
    if _QUALIFIED.search(text):
        return True
    numbers = set(re.findall(r"\b\d+\b", text))
    for line in lines:
        attached = False
        for sentence in _SENTENCE.split(line.get("text", "").strip()):
            if _canonical(sentence) == _canonical(text):
                attached = True
                continue
            if _REFERENCE.match(sentence):
                if attached and _QUALIFIED.search(sentence):
                    return True
                continue
            attached = _related(text, sentence)
            if attached:
                if _QUALIFIED.search(sentence):
                    return True
                other_numbers = set(re.findall(r"\b\d+\b", sentence))
                if numbers and other_numbers and numbers != other_numbers:
                    return True
    return False


def read_parse(question, lines):
    """Route each explicit request and compose only nonconflicting claims."""
    parts = _parts(question)
    trace = {"count": max(1, min(3, len(parts))), "tokens": 0, "invalid": False}
    empty = {"answer": None, "evidence": [], "tokens": 0, "countTrace": trace}
    if not 1 <= len(parts) <= 2:
        return empty
    bindings = []
    for part in parts:
        # Preserve scoped requests verbatim. Do not remove conditional or
        # temporal clauses to make a question easier to answer.
        _, parsed = _requests(part)
        if len(parsed) != 1:
            return empty
        candidates = [_claim(reader(part, lines), lines)
                      for reader in (read_measure, read_control)]
        if any(c is False for c in candidates):
            return empty
        claims = [c for c in candidates if c is not None]
        if (not claims or any(c != claims[0] for c in claims[1:])
                or _conflicted(claims[0], lines)):
            return empty
        bindings.append(claims[0])
    if len({b["text"] for b in bindings}) != len(bindings):
        return empty
    return {"answer": "; ".join(b["text"] for b in bindings),
            "evidence": sorted({b["evidence"][0] for b in bindings}),
            "bindings": bindings, "tokens": 0, "countTrace": trace}
