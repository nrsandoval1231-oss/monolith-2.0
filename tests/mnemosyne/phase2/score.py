"""Score development measurements, never reference text, through Athena's command contract."""
from collections import Counter
import json
import sys


def suggest(request):
    failures = Counter()
    for case in request["results"]:
        if case["runs"]:
            failures.update(case["runs"][0]["detail"]["failures"])
    reasons = []
    if failures["coverage"] or failures["extraneous"]:
        reasons.append("Keep checked premise lines when short answers omit the reasoning chain.")
    if failures["wrong"] or failures["unsupported"] or failures["false_abstention"]:
        reasons.append("Compute arithmetic and traverse relations before generation.")
    settings = request["settings"]["arm"]["values"]
    priorities = (["retain-grounded","stock-grounded","retain-local"] if reasons else
                  ["stock-neural","stock-statistical","stock-symbolic"])
    return {"status":"ok", "changes":[{"arm":v} for v in priorities if v in settings],
            "reason":" ".join(reasons) or "Test lower-cost retrieval on the same cases."}


def score(request):
    if request.get("schema") == "athena.suggest-request.v1":
        return suggest(request)
    if request.get("schema") != "athena.score-request.v1":
        raise ValueError("Unexpected protocol")
    with open(request["cases_file"],encoding="utf8") as f:
        bank=json.load(f)
    case, = (c for c in bank["cases"] if c["id"]==request["case_id"])
    rows=case["input"][request["candidate"]["settings"]["arm"]]
    if not rows or any(type(r["pass"]) is not bool for r in rows):
        raise ValueError("Incomplete arm")
    errors=Counter(r["failure"] for r in rows if not r["pass"])
    return {"status":"ok","score":sum(r["pass"] for r in rows)/len(rows),
            "guardrails":{key:sum(r[key] for r in rows)/len(rows)
                for key in ("unsupported","lost","regression","invalid")},
            "detail":{"failures":dict(errors),"count":len(rows)}}


if __name__=="__main__":
    print(json.dumps(score(json.load(sys.stdin))))
