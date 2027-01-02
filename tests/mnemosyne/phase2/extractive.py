"""Experimental extractive verification for coordinated questions."""
import re

from decompose import clauses
from grounded import grounded
from local_llm import infer


def matching_ids(value, ids, lines):
    """Match complete phrases in excerpt text only, preserving source indices."""
    pattern = re.compile(r"(?<!\w)" + r"\s+".join(re.escape(w) for w in value.split()) + r"(?!\w)", re.I)
    return sorted({i for i in ids if pattern.search(lines[i]["text"])})


def extractive(question, lines, infer_fn=None):
    return _read(question, lines, infer_fn, bind=False)


def atomic(question, lines, infer_fn=None):
    """Return clause-ordered bindings for successfully extracted paired answers."""
    return _read(question, lines, infer_fn, bind=True)


def _read(question, lines, infer_fn, bind):
    if infer_fn is None:
        infer_fn = infer
    parts = clauses(question)
    if not parts:
        return grounded(question, lines, infer_fn)

    tokens = 0
    invalid = False
    supports, answers = [], []
    for part in parts:
        out = infer_fn(part, lines)
        if not isinstance(out, dict) or not {"answer", "evidence", "tokens"} <= out.keys():
            if isinstance(out, dict) and type(out.get("tokens")) is int and out["tokens"] >= 0:
                tokens += out["tokens"]
            invalid = True
            continue
        usage = out.get("tokens")
        if type(usage) is int and usage >= 0:
            tokens += usage
        else:
            invalid = True
        answer, ids = out.get("answer"), out.get("evidence")
        if (out.get("invalid") or not isinstance(ids, list) or
            any(type(i) is not int or not 0 <= i < len(lines) for i in ids) or
            (answer is None and ids != []) or
            (answer is not None and (not isinstance(answer, str) or
             not answer.strip() or len(answer) > 64 or not ids))):
            invalid = True
            continue
        if answer is None:
            continue
        matches = matching_ids(answer.strip(), ids, lines)
        if matches:
            answers.append(answer.strip())
            supports.append(matches)

    if invalid or len(answers) != len(parts):
        result = {"answer": None, "evidence": [], "tokens": tokens}
        if invalid:
            result["invalid"] = True
        return result
    # Two clauses can share a line. Prefer the smallest union, then earliest IDs.
    a, b = min(((a, b) for a in supports[0] for b in supports[1]),
               key=lambda pair: (len(set(pair)), sorted(set(pair)), pair))
    result = {"answer": "; ".join(answers), "evidence": sorted({a, b}), "tokens": tokens}
    if bind:
        result["bindings"] = [{"text": answers[0], "evidence": [a]},
                              {"text": answers[1], "evidence": [b]}]
    return result
