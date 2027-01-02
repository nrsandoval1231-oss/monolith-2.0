"""Question segmentation with independently grounded source-line decisions."""
import http.client
import json
import re

from slot_reader import SYSTEM, decode_slots, schema_for, validate_slots


def infer_joint(parts, lines):
    data = {"questions": parts, "excerpts": [
        {"id": i, "text": line["text"], "date": line["date"], "speaker": line["speaker"]}
        for i, line in enumerate(lines)
    ]}
    request = {
        "model": "local", "messages": [
            {"role": "system", "content": SYSTEM},
            {"role": "user", "content": json.dumps(data, ensure_ascii=False)},
        ],
        "seed": 217, "temperature": 0, "max_tokens": 160,
        "response_format": {"type": "json_schema", "json_schema": {
            "name": "slot_decisions", "schema": schema_for(len(parts), len(lines)),
        }},
    }
    connection = http.client.HTTPConnection("127.0.0.1", 18764, timeout=65)
    try:
        connection.request("POST", "/v1/chat/completions", json.dumps(request).encode(),
                           {"Content-Type": "application/json"})
        response = connection.getresponse()
        if response.status != 200:
            raise RuntimeError(f"Local segment reader HTTP {response.status}")
        return decode_slots(json.loads(response.read()), len(parts), len(lines))
    finally:
        connection.close()


def infer_part(question, lines):
    return infer_joint([question], lines)


_STOP = frozenset("a an the who what when where why how which is are was were do does did "
                  "has have had can could would should of in on at for to and or it its "
                  "their that this about from with by".split())


def retrieve_indices(question, lines, limit=6):
    """Rank each delivered line independently, then retain source order."""
    def terms(text):
        return set(re.findall(r"\w+", text.casefold())) - _STOP

    query = terms(question)
    ranked = sorted(range(len(lines)), key=lambda i: (-len(query & terms(lines[i]["text"])), i))
    if len(ranked) <= limit:
        return list(range(len(lines)))
    cutoff = max(1, len(query & terms(lines[ranked[limit - 1]]["text"])))
    # Keep ties, including zero-score lines when there is no lexical signal.
    return sorted(i for i in ranked if len(query & terms(lines[i]["text"])) >= cutoff) if any(query & terms(lines[i]["text"]) for i in ranked) else list(range(len(lines)))


def counterfactual_parts(mode, question):
    from segment import segment
    from slot_split import slots

    original = slots(question)
    if len(original) != 1:
        return original
    proposed = segment(question)
    if not isinstance(proposed, list) or len(proposed) != 2 or any(
            not isinstance(p, str) or not p.strip() for p in proposed):
        return original
    joined = " ".join(proposed)
    if not question.endswith(joined):
        return original
    if mode == "joined":
        return [joined]
    prefix = question[:-len(joined)]
    return [prefix + proposed[0], proposed[1]]


def read_parts(mode, question, lines, infer_fn=None):
    from segment import segment
    from segment_model import model_parts

    if mode not in ("segment", "modelsplit", "blend", "isolated", "joined", "preserved"):
        raise ValueError("unknown segment reader mode")
    tokens = 0
    parts = counterfactual_parts(mode, question) if mode in ("joined", "preserved") else segment(question)
    if mode == "modelsplit" or (mode == "blend" and len(parts) == 1):
        parts, tokens, invalid = model_parts(question)
        if invalid:
            return {"answer": None, "evidence": [], "tokens": tokens, "invalid": True}
    empty = {"answer": None, "evidence": [], "tokens": tokens}
    if not isinstance(parts, list) or not 1 <= len(parts) <= 2 or any(
            not isinstance(p, str) or not p.strip() for p in parts):
        return {**empty, "invalid": True}
    ids = []
    if mode != "isolated":
        output = (infer_fn or infer_joint)(parts, lines)
        usage = output.get("tokens") if isinstance(output, dict) else None
        if type(usage) is int and usage >= 0:
            tokens += usage
        empty["tokens"] = tokens
        if not isinstance(output, dict) or type(usage) is not int or usage < 0 or output.get("invalid"):
            return {**empty, "invalid": True}
        decisions = output.get("slots")
        if not isinstance(decisions, list) or len(decisions) != len(parts):
            return {**empty, "invalid": True}
        checked = validate_slots({f"slot{i}": item for i, item in enumerate(decisions)},
                                 len(parts), len(lines))
        if checked is None:
            return {**empty, "invalid": True}
        if any(item["status"] != "supported" for item in checked):
            return empty
        ids = [item["id"] for item in checked]
        if any(not isinstance(lines[i].get("text"), str) or not lines[i]["text"].strip() for i in ids):
            return {**empty, "invalid": True}
        return render_parts(ids, lines, tokens)
    missing = False
    invalid = False
    for part in parts:
        indices = retrieve_indices(part, lines) if mode == "isolated" else list(range(len(lines)))
        selected = [lines[i] for i in indices]
        output = (infer_fn or infer_part)(part, selected)
        usage = output.get("tokens") if isinstance(output, dict) else None
        if type(usage) is int and usage >= 0:
            tokens += usage
        if not isinstance(output, dict) or type(usage) is not int or usage < 0 or output.get("invalid"):
            invalid = True
            continue
        decisions = output.get("slots")
        if not isinstance(decisions, list) or len(decisions) != 1:
            invalid = True
            continue
        checked = validate_slots({"slot0": decisions[0]}, 1, len(selected))
        if checked is None:
            invalid = True
        elif checked[0]["status"] != "supported":
            missing = True
        else:
            index = indices[checked[0]["id"]]
            if not isinstance(lines[index].get("text"), str) or not lines[index]["text"].strip():
                invalid = True
            else:
                ids.append(index)
    empty["tokens"] = tokens
    if invalid:
        return {**empty, "invalid": True}
    if missing:
        return empty
    return render_parts(ids, lines, tokens)


def render_parts(ids, lines, tokens):
    texts = [lines[i]["text"] for i in ids]
    result = {"answer": "; ".join(texts), "evidence": sorted(set(ids)), "tokens": tokens}
    if len(ids) == 2:
        result["bindings"] = [{"text": text, "evidence": [i]} for text, i in zip(texts, ids)]
    return result
