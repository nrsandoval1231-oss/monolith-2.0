"""Route explicit two-part requests to the frozen segment reader."""

from joint_plan import joint_plan
from segment import segment
from segment_reader import read_parts


def gated_route(question):
    """Choose the segment reader only for a valid two-part segmentation."""
    parts = segment(question)
    if (isinstance(parts, list) and len(parts) == 2
            and all(isinstance(part, str) and part.strip() for part in parts)):
        return "segment"
    return "joint"


def read_gated(mode, question, lines):
    """Optionally retry a protocol failure once, retaining usage and retry count.

    A valid abstention is final. The retry count records the failed first
    protocol attempt even when the fallback succeeds.
    """
    if mode not in ("gated", "repair"):
        raise ValueError("unknown gated reader mode")
    route = gated_route(question)
    result = (read_parts("segment", question, lines) if route == "segment"
              else joint_plan(question, lines))
    if mode != "repair" or not result.get("invalid"):
        return {**result, "retries": 0}
    fallback = read_parts("blend", question, lines)
    return {**fallback, "tokens": result["tokens"] + fallback["tokens"], "retries": 1}
