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
    from batch import cached, specification
    path = folder / (key + ".reply")
    pin = os.environ.get("MNEMOSYNE_ARCHIVE_SHA256")
    if pin:
        raw = {p.stem:p.read_bytes() for p in sorted(folder.glob("*.reply"))}
        if hashlib.sha256(b"".join(raw.values())).hexdigest() != pin:
            raise ValueError("Archive mismatch")
        row = json.loads(raw[key])
        spec = "legacy:" + pin
    else:
        spec = specification()
        row = cached(path,key,spec)
    trace = {"request":key,"reply":hashlib.sha256(json.dumps(row,sort_keys=True).encode()).hexdigest(),"spec":spec}
    if row["key"] != key:
        raise ValueError("Writer input mismatch")
    try:
        return dict(decode(row["body"],len(lines)),replay=trace)
    except (ValueError, RuntimeError, TypeError, KeyError):
        return {"answer":None,"evidence":[],"tokens":row["body"]["usage"]["total_tokens"],"invalid":True,"replay":trace}
