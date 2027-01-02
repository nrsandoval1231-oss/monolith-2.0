"""Count first, then bind distinct claims within eligible source passages."""
import http.client
import re

from count_reader import _infer_two, _select, predict_count
from rolebind_reader import _role_conflict, _year_conflict
from slot_reader import validate_slots


_VERB = r"(?:is|are|was|were|has|have|had|will|can|must|owns?|leads?|manages?|"
_VERB += r"starts?|ends?|begins?|runs?|reports?|covers?|costs?|remains?|became|"
_VERB += r"approved|assigned|scheduled|moved|chose|decided|delivers?|requires?|due)"
_CLAUSE = re.compile(r"^(?:[\w'-]+\s+){1,4}" + _VERB + r"\b", re.I)
_BOUNDARY = re.compile(r";\s*|(?<=[.!?])\s+(?=[A-Z])")
_AND = re.compile(r",?\s+and\s+", re.I)


def _atomic_lines(lines):
    """Retain literal substrings and map each to its original eligible line."""
    atoms, origins = [], []
    for index, line in enumerate(lines):
        text = line.get("text")
        if not isinstance(text, str) or not text.strip():
            continue
        for piece in _BOUNDARY.split(text):
            piece = piece.strip()
            if not piece:
                continue
            start = 0
            for match in _AND.finditer(piece):
                left, right = piece[start:match.start()].strip(), piece[match.end():].strip()
                if _CLAUSE.match(left) and _CLAUSE.match(right):
                    atoms.append({**line, "text": left})
                    origins.append(index)
                    start = match.end()
            tail = piece[start:].strip()
            if tail:
                atoms.append({**line, "text": tail})
                origins.append(index)
    return atoms, origins


def _claim_key(text):
    return " ".join(re.findall(r"\w+", text.casefold()))


def read_fact(question, lines, infer_fn=None, count_fn=None):
    prediction = predict_count("countmodel", question, count_fn)
    return _read_predicted(prediction, question, lines, infer_fn)


def read_fact_syntax(question, lines, infer_fn):
    """Use the frozen syntax count with an injected offline source selector."""
    prediction = predict_count("countsyntax", question)
    return _read_predicted(prediction, question, lines, infer_fn)


def _read_predicted(prediction, question, lines, infer_fn):
    if prediction["invalid"] or prediction["count"] == 1:
        return {**_select(prediction, question, lines, infer_fn), "countTrace": prediction}
    atoms, origins = _atomic_lines(lines)
    empty = {"answer": None, "evidence": [], "tokens": prediction["tokens"], "countTrace": prediction}
    if len({_claim_key(atom["text"]) for atom in atoms}) < 2:
        return empty
    try:
        output = (infer_fn or _infer_two)(question, atoms)
    except (OSError, http.client.HTTPException, RuntimeError, ValueError):
        return {**empty, "invalid": True}
    usage = output.get("tokens") if isinstance(output, dict) else None
    if type(usage) is int and usage >= 0:
        empty["tokens"] += usage
    if (not isinstance(output, dict) or type(usage) is not int or usage < 0
            or output.get("invalid") or type(output.get("count")) is not int
            or output["count"] != 2):
        return {**empty, "invalid": True}
    slots = output.get("slots")
    if not isinstance(slots, list) or len(slots) != 2:
        return {**empty, "invalid": True}
    checked = validate_slots({f"slot{i}": slot for i, slot in enumerate(slots)}, 2, len(atoms))
    if checked is None:
        return {**empty, "invalid": True}
    if any(slot["status"] != "supported" for slot in checked):
        return empty
    ids = [slot["id"] for slot in checked]
    texts = [atoms[i]["text"] for i in ids]
    if _claim_key(texts[0]) == _claim_key(texts[1]):
        return empty
    for text in texts:
        if _year_conflict(question, text) or _role_conflict(question, text, atoms):
            return empty
    bindings = [{"text": text, "evidence": [origins[i]]} for text, i in zip(texts, ids)]
    return {**empty, "answer": "; ".join(texts), "evidence": sorted({origins[i] for i in ids}),
            "bindings": bindings}
