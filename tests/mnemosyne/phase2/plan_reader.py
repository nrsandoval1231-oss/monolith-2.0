"""Experimental request planning and deterministic partition controls."""
import re

from segment import segment
from segment_reader import infer_joint, render_parts
from slot_reader import validate_slots

_QUESTION = re.compile(r"^(?:who|what|when|where|which|why|how|is|are|was|were|do|does|did|can|could|will|would|has|have|had|should)\s+\S", re.I)
_DEPENDENT = re.compile(r"^\w+\s+(?:(?:is|are|was|were|do|does|did|can|could|will|would|has|have|had|should)\s+)?(?:it|they|he|she|this|that|these|those|its|their|his|her)\b", re.I)
_DISCOURSE = re.compile(r"^(?:(?:also|then|furthermore|additionally|finally|first|second|next|in addition|on the other hand)[, :]+|(?:\d+[.)]|[-*•])\s+)", re.I)
_SCOPE = re.compile(r"^(?:for|regarding|concerning|about|in the case of|with respect to)\s+[^,?.!\n]+,\s*", re.I)
_SCOPE_SENTENCE = re.compile(r"^(?:regarding|concerning|about|with respect to)\s+[^?.!\n]+\.\s+", re.I)
_UNSAFE = re.compile(r'["“”\[\]{}()\x60!]|\.{2,}|\?\S')
_COORD = re.compile(r"\b(?:and|or|also)\s+(?:who|what|when|where|which|why|how)\b", re.I)


def partition(question):
    """Split explicit sentences, retaining a shared topical prefix on both requests.

    Uncertain boundaries stay intact. This control uses syntax alone.
    """
    body = question.strip()
    if not body or _UNSAFE.search(body):
        return [question]
    scope = ""
    match = _SCOPE_SENTENCE.match(body) or _SCOPE.match(body)
    if match:
        scope = match.group().strip().rstrip(".,") + ", "
        body = body[match.end():].strip()
    else:
        # Preserve a heading or introductory sentence as context for both parts.
        # Require an explicit delimiter and a question/list start after it.
        prefix = re.match(r"^([^?\n.:]{1,160}[.:])\s+(.+)$", body, re.S)
        if prefix:
            intro, rest = prefix.groups()
            candidate = _DISCOURSE.sub("", rest, count=1).strip()
            if _QUESTION.match(candidate):
                scope = intro + " "
                body = rest.strip()
    # Question marks are the only request terminators. Lines may carry list markers.
    chunks = re.findall(r"[^?]+\?", body)
    if len(chunks) != 2 or "".join(chunks).strip() != body:
        return [question]
    parts = []
    for chunk in chunks:
        part = chunk.strip()
        while (marker := _DISCOURSE.match(part)):
            part = part[marker.end():].strip()
        if not _QUESTION.match(part) or "." in part or "\n" in part or _COORD.search(part):
            return [question]
        parts.append(part)
    if _DEPENDENT.match(parts[1]) and not scope:
        return [question]
    return [scope + part for part in parts]


def read_plan(mode, question, lines, infer_fn=None):
    """Plan requests, then render only complete validated source bindings."""
    tokens = 0
    invalid = False
    if mode == "partition":
        parts = partition(question)
    elif mode == "cascade":
        parts = segment(question)
        if not isinstance(parts, list) or len(parts) != 2:
            from request_plan import request_plan
            parts, tokens, invalid = request_plan(question)
    elif mode == "planner":
        from request_plan import request_plan
        parts, tokens, invalid = request_plan(question)
    else:
        raise ValueError("unknown plan reader mode")
    empty = {"answer": None, "evidence": [], "tokens": tokens if type(tokens) is int and tokens >= 0 else 0}
    if invalid or type(tokens) is not int or tokens < 0 or not isinstance(parts, list) or not 1 <= len(parts) <= 2 or any(not isinstance(p, str) or not p.strip() for p in parts):
        return {**empty, "invalid": True}
    output = (infer_fn or infer_joint)(parts, lines)
    usage = output.get("tokens") if isinstance(output, dict) else None
    if type(usage) is int and usage >= 0:
        empty["tokens"] += usage
    if not isinstance(output, dict) or type(usage) is not int or usage < 0 or output.get("invalid"):
        return {**empty, "invalid": True}
    decisions = output.get("slots")
    if not isinstance(decisions, list) or len(decisions) != len(parts):
        return {**empty, "invalid": True}
    checked = validate_slots({f"slot{i}": item for i, item in enumerate(decisions)}, len(parts), len(lines))
    if checked is None:
        return {**empty, "invalid": True}
    if any(item["status"] != "supported" for item in checked):
        return empty
    ids = [item["id"] for item in checked]
    if any(not isinstance(lines[i].get("text"), str) or not lines[i]["text"].strip() for i in ids):
        return {**empty, "invalid": True}
    return render_parts(ids, lines, empty["tokens"])
