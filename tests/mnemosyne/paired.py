"""Athena command over a precomputed development factorial, grouped by scenario family."""
import json
import sys


def measure(request):
    if request["schema"] != "athena.score-request.v1":
        raise ValueError("Wrong protocol")
    with open(request["cases_file"], encoding="utf-8") as f:
        bank = json.load(f)
    if bank.get("schema") != "athena.cases.v1":
        raise ValueError("Wrong schema")
    case, = (c for c in bank["cases"] if c["id"] == request["case_id"])
    record, = (r for r in case["input"] if r["settings"] == request["candidate"]["settings"])
    flags = record["pairs"]
    if not flags or any(len(pair) != 2 or any(type(v) is not bool for v in pair) for pair in flags):
        raise ValueError("Invalid paired outcomes")
    return {"status": "ok", "score": sum(hit and intact for hit, intact in flags)/len(flags),
            "guardrails": {"missing_evidence": sum(not intact for _, intact in flags)/len(flags)},
            "detail": {"rows": len(flags), "key_matches": sum(hit for hit, _ in flags)}}


if __name__ == "__main__":
    print(json.dumps(measure(json.load(sys.stdin))))
