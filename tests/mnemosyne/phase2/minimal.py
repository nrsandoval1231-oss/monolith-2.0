"""Select a compact proof from the reader's own cited excerpts."""
import re
from grounded import terms, facts, compute, result, UNKNOWN

_CUE = re.compile(r"\b(?:if|unless|only after|once|because|correction|corrected|revised|rather|instead|wrong|moved|changed|replacing|not|no longer)\b", re.I)
_HEADER = re.compile(r"(?:ChatGPT · Imported chat|thanks|okay|understood|got it|I see|thanks for the update)[.!]?", re.I)
_CALC = re.compile(r"\b(?:days?|elapsed|earlier|earliest|later|latest|total|combined|sum|across|in all|altogether|difference|more|fewer|remain|remaining|left|less)\b", re.I)

def anchors(text):
    stop = set("the who what when where which how why was were are is did does for and from that this with".split())
    return set(re.findall(r"[a-z]{3,}", text.casefold())) - stop

def minimal(question, lines, infer):
    """Keep proof edges from the model response, with original source offsets."""
    kept = [i for i, line in enumerate(lines) if not _HEADER.fullmatch(line["text"].strip())]
    if not kept:
        return result()
    subset = [lines[i] for i in kept]
    direct, _ = facts(question, subset)
    if _CALC.search(question):
        exact = compute(question, subset, direct)
        if exact is not None and exact["answer"] is not None:
            exact["evidence"] = [kept[i] for i in exact["evidence"]]
            return exact
    out = infer(question, subset)
    if out.get("invalid") or out["answer"] is None:
        return out
    cited = sorted(set(out["evidence"]))
    if any(type(i) is not int or not 0 <= i < len(subset) for i in cited):
        raise ValueError("Invalid proof citation")
    if not cited:
        raise ValueError("Answer has no proof")
    # Arithmetic and yes/no answers need the entire cited derivation.
    if (_CALC.search(question) or out["answer"].casefold() in ("yes", "no", "user", "assistant")
            or any(_CUE.search(subset[i]["text"]) for i in cited)):
        out["evidence"] = [kept[i] for i in cited]
        return out
    q, a = anchors(question), anchors(out["answer"])
    if not q or not a:
        out["evidence"] = [kept[i] for i in cited]
        return out
    words = {i:anchors(subset[i]["text"]) for i in cited}
    # Shortest path through cited excerpts only. Never expand to other history.
    starts = [i for i in cited if words[i] & q]
    ends = {i for i in cited if words[i] & a}
    queue = [[i] for i in starts]
    seen = set(starts)
    proof = None
    for path in queue:
        node = path[-1]
        if node in ends:
            proof = path
            break
        for j in cited:
            if j not in seen and words[node] & words[j]:
                seen.add(j)
                queue.append(path + [j])
    if proof is None:
        proof = cited
    # Keep explicit qualifications and corrections supplied by the reader.
    proof = set(proof) | {i for i in cited if _CUE.search(subset[i]["text"])}
    out["evidence"] = [kept[i] for i in sorted(proof)]
    return out
