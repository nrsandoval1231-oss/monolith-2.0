"""Conditional replay of frozen visible claims and independent counts."""
import hashlib
import json

from cache_reader import _indices, _load_cache
from request_frames import split_requests
from segment_reader import render_parts


def read_conditional(mode, question, lines):
    if mode not in ("timeverify", "timealign", "condraw", "condsplit", "condcount", "condrule", "condlearn", "scopeyear", "scopeorder"):
        raise ValueError("unknown conditional cache mode")
    key = hashlib.sha256(json.dumps(
        {"question": question, "lines": lines}, ensure_ascii=False,
        separators=(",", ":")).encode()).hexdigest()
    cache, digest = _load_cache()
    if key not in cache:
        raise KeyError("input missing from final cache: " + key)
    entry = cache[key]
    if not isinstance(entry, dict) or set(entry) != {"primary", "count"}:
        raise ValueError("invalid conditional cache entry: " + key)
    primary = _indices(entry["primary"], lines)
    consulted = False

    def finish(decision, ids=None, invalid=False):
        result = render_parts(ids, lines, 0) if ids else {
            "answer": None, "evidence": [], "tokens": 0}
        if invalid:
            result["invalid"] = True
        result["cacheTrace"] = {"key": key, "sha256": digest,
                                "decision": decision, "consulted": consulted}
        return result

    if primary is None:
        return finish("invalid", invalid=True)
    if not primary:
        return finish("abstain")
    if len(primary) == 1:
        if mode == "condsplit" and len(split_requests(question)) == 2:
            return finish("veto")
        if mode in ('condrule', 'condlearn'):
            if mode == "condrule":
                from request_features import predict_pair
            else:
                from learned_requests import predict_pair
            if predict_pair(question):
                return finish("veto")
        if mode in ("condcount", "scopeyear", "scopeorder", "timeverify", "timealign"):
            consulted = True
            count = entry["count"]
            if type(count) is not int or count not in (1, 2):
                return finish("count_invalid", invalid=True)
            if count == 2:
                return finish("veto")
    if mode in ("scopeyear", "scopeorder"):
        from event_scope import conflict
        if any(conflict(question, text) for text in entry["primary"]):
            return finish("scope_veto")
        if mode == "scopeorder" and len(primary) == 2:
            from claim_order import should_reverse
            if should_reverse(question, entry["primary"]):
                return finish("reorder", primary[::-1])
    if mode in ("timeverify", "timealign"):
        from date_roles import conflicts
        if any(conflicts(question, text) for text in entry["primary"]):
            return finish("date_veto")
        if mode == "timealign" and len(primary) == 2:
            from role_assignment import should_reverse
            if should_reverse(question, entry["primary"]):
                return finish("reorder", primary[::-1])
    return finish("answer", primary)
