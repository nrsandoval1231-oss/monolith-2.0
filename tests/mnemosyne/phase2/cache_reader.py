"""Replay frozen final visible claims without model calls."""
import hashlib
import json
import os
from pathlib import Path

from segment_reader import render_parts


def _unique_object(pairs):
    result = {}
    for key, value in pairs:
        if key in result:
            raise ValueError("duplicate key in final cache")
        result[key] = value
    return result


def _load_cache():
    path = os.environ.get("MNEMOSYNE_FINAL_CACHE")
    expected = os.environ.get("MNEMOSYNE_FINAL_SHA256")
    if not path or not expected:
        raise RuntimeError("MNEMOSYNE_FINAL_CACHE and MNEMOSYNE_FINAL_SHA256 are required")
    data = Path(path).read_bytes()
    digest = hashlib.sha256(data).hexdigest()
    if digest != expected.lower():
        raise RuntimeError("final cache SHA256 mismatch")
    cache = json.loads(data, object_pairs_hook=_unique_object)
    if not isinstance(cache, dict):
        raise ValueError("final cache must be an object")
    return cache, digest


def _indices(claims, lines):
    """Return source indices, or None for invalid claims."""
    if claims is None:
        return None
    if not isinstance(claims, list) or len(claims) > 2:
        return None
    indices = []
    for claim in claims:
        if not isinstance(claim, str) or not claim.strip():
            return None
        matches = [i for i, line in enumerate(lines) if line.get("text") == claim]
        if len(matches) != 1 or matches[0] in indices:
            return None
        indices.append(matches[0])
    return indices


def read_cache(mode, question, lines):
    if mode not in ("cacheraw", "cachevote", "cachecheck"):
        raise ValueError("unknown cache reader mode")
    key = hashlib.sha256(json.dumps(
        {"question": question, "lines": lines}, ensure_ascii=False,
        separators=(",", ":")).encode()).hexdigest()
    cache, digest = _load_cache()
    if key not in cache:
        raise KeyError("input missing from final cache: " + key)
    entry = cache[key]
    if not isinstance(entry, dict) or set(entry) != {"primary", "secondary"}:
        raise ValueError("invalid final cache entry: " + key)
    primary = _indices(entry["primary"], lines)
    secondary = _indices(entry["secondary"], lines)

    def finish(decision, ids=None, invalid=False):
        if ids:
            result = render_parts(ids, lines, 0)
        else:
            result = {"answer": None, "evidence": [], "tokens": 0}
            if invalid:
                result["invalid"] = True
        result["cacheTrace"] = {"key": key, "sha256": digest, "decision": decision}
        return result

    if primary is None:
        return finish("invalid", invalid=True)
    if mode == "cachevote":
        if secondary is None:
            return finish("invalid", invalid=True)
        if set(primary) != set(secondary):
            return finish("disagree")
    if mode == "cachecheck":
        from cache_guard import permit
        if not permit(question, lines, entry["primary"], entry["secondary"]):
            return finish("guard_abstain")
    return finish("answer" if primary else "abstain", primary)
