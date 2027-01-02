"""Question-only count prediction followed by validated source binding."""
import http.client
import json
import re

from joint_plan import decode_joint, joint_schema
from rolebind_reader import read_rolebind

COUNT_SYSTEM = """Determine whether the question requests one fact or two distinct
facts. Coordinated noun phrases can request two facts. Qualifiers, compound
names and alternative descriptions of one fact do not add a request. Return
only JSON with count 1 or 2. Do not answer the question."""


def _syntax_count(question):
    """Count explicit requests and coordinated heads under a shared scope."""
    text = question.strip()
    # Introductory scope applies to the following request.
    text = re.sub(r"^(?:for|regarding|concerning|about|in|with respect to)\s+[^,?;]+,\s*",
                  "", text, flags=re.I)
    start = r"(?:what|who|when|where|which|why|how|tell me|list|give me|provide|identify|show me)\b"
    clauses = [part.strip(" ?.! ") for part in re.split(r"\s*;\s*|(?<=\?)\s+", text)]
    if len(clauses) == 2 and all(re.match(start, part, re.I) for part in clauses):
        return 2
    imperatives = r"(?:tell me|list|give me|provide|identify|show me|describe)"
    commands = re.split(r"\s+and\s+(?=" + imperatives + r"\b)", text, flags=re.I)
    if len(commands) == 2 and all(re.match(imperatives + r"\s+\S", part, re.I)
                                  for part in commands):
        return 2
    match = re.match(r"\s*(?:what (?:are|is|were|was)|tell me|list|give me|provide|identify|show me)\s+"
                     r"([^?.!;:\n]+)[?.!]?\s*$", text, re.I)
    if not match:
        return 1
    head = re.split(r"\s+(?:for|of|on|in|with|from|at|about|regarding)\s+",
                    match[1], maxsplit=1, flags=re.I)[0]
    parts = re.split(r"\s+and\s+", head, flags=re.I)
    heads = {"owner", "deadline", "date", "time", "location", "cost", "budget",
             "status", "priority", "name", "address", "reason", "quantity",
             "count", "duration", "version", "risk", "decision", "result"}
    words = [re.findall(r"[a-z]+", part.casefold()) for part in parts]
    if len(words) != 2 or not all(words):
        return 1
    if all(len(w) <= 4 and w[-1] in heads for w in words) and words[0][-1] != words[1][-1]:
        return 2
    # Repeated determiners mark parallel noun phrases even for unfamiliar
    # property names. Exclude conjunctions inside a property complement.
    determiner = r"^(?:the|its|their|a|an)\s+"
    if (all(re.match(determiner, part.strip(), re.I) for part in parts)
            and all(len(w) <= 4 for w in words)
            and words[0][-1] != words[1][-1]):
        return 2
    bare = [re.sub(determiner, "", part.strip(), flags=re.I) for part in parts]
    if all(re.fullmatch(r"[a-z]+", part) for part in bare) and bare[0] != bare[1]:
        return 2
    return 1


def _post(request):
    connection = http.client.HTTPConnection("127.0.0.1", 18764, timeout=65)
    try:
        connection.request("POST", "/v1/chat/completions", json.dumps(request).encode(),
                           {"Content-Type": "application/json"})
        response = connection.getresponse()
        if response.status != 200:
            raise RuntimeError(f"Local count reader HTTP {response.status}")
        return json.loads(response.read())
    finally:
        connection.close()


def _infer_count(question):
    schema = {"type": "object", "properties": {"count": {"type": "integer", "enum": [1, 2]}},
              "required": ["count"], "additionalProperties": False}
    return _post({"model": "local", "messages": [
        {"role": "system", "content": COUNT_SYSTEM}, {"role": "user", "content": question}],
        "seed": 217, "temperature": 0, "max_tokens": 32,
        "response_format": {"type": "json_schema", "json_schema": {"name": "count", "schema": schema}}})


def _decode_count(body):
    usage = body.get("usage") if isinstance(body, dict) else None
    usage = usage.get("total_tokens") if isinstance(usage, dict) else None
    tokens = usage if type(usage) is int and usage > 0 else 0
    bad = {"count": None, "tokens": tokens, "invalid": True}
    try:
        choice, = body["choices"]
        value = json.loads(choice["message"]["content"])
        if (not tokens or choice["finish_reason"] != "stop" or not isinstance(value, dict)
                or set(value) != {"count"} or type(value["count"]) is not int or value["count"] not in (1, 2)):
            return bad
        return {"count": value["count"], "tokens": tokens, "invalid": False}
    except (KeyError, TypeError, ValueError):
        return bad


def predict_count(mode, question, infer_fn=None):
    if mode == "countsyntax":
        return {"count": _syntax_count(question), "tokens": 0, "invalid": False}
    if mode != "countmodel":
        raise ValueError("unknown count reader mode")
    try:
        return _decode_count((infer_fn or _infer_count)(question))
    except (OSError, http.client.HTTPException, RuntimeError, ValueError):
        return {"count": None, "tokens": 0, "invalid": True}


def _infer_two(question, lines):
    from joint_plan import SYSTEM

    schema = joint_schema(len(lines))
    schema["properties"]["count"]["enum"] = [2]
    data = {"question": question, "excerpts": [
        {"id": i, "text": line["text"], "date": line["date"], "speaker": line["speaker"]}
        for i, line in enumerate(lines)]}
    body = _post({"model": "local", "messages": [
        {"role": "system", "content": SYSTEM + "\nTwo distinct facts are requested. Select evidence independently for each."},
        {"role": "user", "content": json.dumps(data, ensure_ascii=False)}],
        "seed": 217, "temperature": 0, "max_tokens": 180,
        "response_format": {"type": "json_schema", "json_schema": {"name": "joint_plan", "schema": schema}}})
    result = decode_joint(body, len(lines))
    if not result.get("invalid") and (result["count"] != 2 or (
            all(slot["status"] == "supported" for slot in result["slots"])
            and result["slots"][0]["id"] == result["slots"][1]["id"])):
        return {"invalid": True, "tokens": result["tokens"]}
    return result


def read_count(mode, question, lines, infer_fn=None, count_fn=None):
    prediction = predict_count(mode, question, count_fn)
    result = _select(prediction, question, lines, infer_fn)
    return {**result, "countTrace": prediction}


def _select(prediction, question, lines, infer_fn):
    if prediction["invalid"]:
        return {"answer": None, "evidence": [], "tokens": prediction["tokens"], "invalid": True}
    if prediction["count"] == 1:
        result = read_rolebind(question, lines, infer_fn)
    else:
        def checked(q, ls):
            output = (infer_fn or _infer_two)(q, ls)
            if isinstance(output, dict) and not output.get("invalid"):
                slots = output.get("slots")
                if output.get("count") != 2 or (isinstance(slots, list) and len(slots) == 2
                        and all(isinstance(s, dict) and s.get("status") == "supported" for s in slots)
                        and slots[0].get("id") == slots[1].get("id")):
                    return {"invalid": True, "tokens": output.get("tokens", 0)}
            return output
        result = read_rolebind(question, lines, checked)
    return {**result, "tokens": result["tokens"] + prediction["tokens"]}
