"""Experimental reader for independently stated, coordinated questions."""
import re

from grounded import grounded
from local_llm import infer


_CLAUSE = re.compile(
    r"(?:\?\s+|\s+(?:and|also)\s+)(?=(?:who|what|when|where|which|why|how)\b)", re.I
)


def clauses(question):
    """Split explicit interrogatives only. Shared subjects and lists stay intact."""
    text = question.strip().rstrip("?")
    # Preserve the shared topic on both subqueries, including indirect questions.
    scope = re.match(r"^([^?!.]*?,\s+)(?=(?:who|what|when|where|which|why|how)\b)", text, re.I)
    prefix = scope.group(1) if scope else ""
    parts = _CLAUSE.split(text[len(prefix):])
    if len(parts) != 2 or not all(re.match(
        r"^(?:who|what|when|where|which|why|how)\b\s+\S", p.strip(), re.I
    ) for p in parts):
        return []
    return [prefix + p.strip().rstrip("?.!") + "?" for p in parts]


def decompose(question, lines, infer_fn=None):
    """Return the grounded contract, preserving original excerpt indices."""
    if infer_fn is None:
        infer_fn = infer
    parts = clauses(question)
    if not parts:
        return grounded(question, lines, infer_fn)

    answers, evidence = [], set()
    tokens = 0
    invalid = False

    def checked(q, excerpts):
        nonlocal tokens, invalid
        out = infer_fn(q, excerpts)
        if not isinstance(out, dict):
            invalid = True
            return {"answer": None, "evidence": [], "tokens": 0, "invalid": True}
        usage = out.get("tokens")
        if type(usage) is int and usage >= 0:
            tokens += usage
        else:
            invalid = True
        answer, ids = out.get("answer"), out.get("evidence")
        valid_ids = (isinstance(ids, list) and all(
            type(i) is int and 0 <= i < len(excerpts) for i in ids))
        if (out.get("invalid") or not valid_ids or
            (answer is None and ids != []) or
            (answer is not None and (not isinstance(answer, str) or
             not answer.strip() or len(answer) > 64 or not ids))):
            invalid = True
        if invalid:
            return {"answer": None, "evidence": [], "tokens": 0, "invalid": True}
        return out

    for part in parts:
        out = grounded(part, lines, checked)
        if out.get("invalid"):
            invalid = True
        if out["answer"] is None or invalid:
            break
        answers.append(out["answer"])
        evidence.update(out["evidence"])
    if invalid or len(answers) != len(parts):
        result = {"answer": None, "evidence": [], "tokens": tokens}
        if invalid:
            result["invalid"] = True
        return result
    return {"answer": "; ".join(answers), "evidence": sorted(evidence), "tokens": tokens}
