"""Inference-free lexical assignment through the stock rolebind checks.

The injected planner is deterministic. It accepts only complete source lines,
since the stock renderer emits whole lines rather than extracted sentences.
"""
from rolebind_reader import read_rolebind
from slot_align import read_align


def read_control(question, lines):
    """Run the stock rolebind vetoes with a deterministic planner."""
    trace = {"count": 1, "tokens": 0, "invalid": False}

    def plan(q, source):
        nonlocal trace
        result = read_align(q, source)
        trace = result["countTrace"]
        count = trace["count"]
        if count not in (1, 2):
            count = 1
        absent = {"status": "absent", "id": None}
        decisions = [dict(absent) for _ in range(count)]
        bindings = result.get("bindings", [])
        if result.get("answer") and len(bindings) == count:
            ids = []
            for binding in bindings:
                cited = binding.get("evidence", [])
                if (len(cited) != 1 or type(cited[0]) is not int
                        or not 0 <= cited[0] < len(source)
                        or binding.get("text") != source[cited[0]].get("text")):
                    break
                ids.append(cited[0])
            if len(ids) == count and len(set(ids)) == count:
                decisions = [{"status": "supported", "id": i} for i in ids]
        return {"count": count, "slots": decisions, "tokens": 0}

    result = read_rolebind(question, lines, infer_fn=plan)
    return {**result, "countTrace": trace}
