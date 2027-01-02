"""Export synthetic delivered passages and replay only byte-matched generation requests."""
import hashlib
import json
import os
from pathlib import Path
from local_llm import decode


def exchange(mode, question, lines):
    payload = {"question": question, "lines": lines}
    key = hashlib.sha256(json.dumps(payload, sort_keys=True).encode()).hexdigest()
    folder = Path(os.environ["MNEMOSYNE_EXCHANGE"])
    if mode == "capture":
        path = folder / (key + ".request")
        if path.exists():
            if json.loads(path.read_bytes()) != payload:
                raise ValueError("Conflicting request")
        else:
            with path.open("x", encoding="utf8") as out:
                json.dump(payload, out)
        return {"answer": None, "evidence": [], "tokens": 0}
    row = json.loads((folder / (key + ".reply")).read_bytes())
    if row["key"] != key:
        raise ValueError("Writer input mismatch")
    try:
        return decode(row["body"],len(lines))
    except (ValueError, RuntimeError, TypeError, KeyError):
        return {"answer":None,"evidence":[],"tokens":row["body"]["usage"]["total_tokens"],"invalid":True}

