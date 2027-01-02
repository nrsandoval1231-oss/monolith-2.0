"""Aggregate full application receipts, run Athena tuning or freeze a development transfer check."""
from collections import Counter, defaultdict
import argparse
import json
import math
from pathlib import Path
import shutil
import subprocess
import sys
from sweep import atomic, digest, validate

HERE=Path(__file__).resolve().parent
BASE="stock-local"


def norm(text):
    return None if text is None else " ".join(text.casefold().split())


def classify(c,r):
    expected=c["expected"]
    hit=norm(r["answer"])==norm(expected)
    abstained=r["abstained"]
    if abstained != (r["answer"] is None):
        raise ValueError("Inconsistent disposition")
    invalid=bool(r["invalid"])
    support=not abstained and (not r["cited"] or not hit)
    coverage=r["coveredRequired"]
    if invalid: reason="invalid"
    elif not r["intact"]: reason="delivery"
    elif abstained and expected is not None: reason="false_abstention"
    elif not abstained and expected is None: reason="overanswer"
    elif not hit: reason="wrong"
    elif not abstained and not r["cited"]: reason="unsupported"
    elif not abstained and not coverage["all"]: reason="coverage"
    elif not abstained and coverage["unrelated"]: reason="extraneous"
    else: reason="pass"
    return {"pass":reason=="pass","failure":reason,"unsupported":support,
            "lost":not r["intact"],"invalid":invalid,"hit":hit and not invalid,
            "abstained":abstained,"should_abstain":expected is None,
            "unrelated":bool(coverage["unrelated"]),"tokens":r["tokens"],"ms":r["ms"]}


def summary(rows):
    n=len(rows)
    hits=sum(r["pass"] for r in rows)
    z=1.95996398454
    p=hits/n
    mid=(p+z*z/(2*n))/(1+z*z/n)
    width=z*math.sqrt(p*(1-p)/n+z*z/(4*n*n))/(1+z*z/n)
    return {"n":n,"strict":hits,"wilson95":[max(0,mid-width),min(1,mid+width)],
            "failures":dict(Counter(r["failure"] for r in rows if not r["pass"])),
            "p95_ms":round(sorted(r["ms"] for r in rows)[math.ceil(.95*n)-1],3),
            "correct_abstentions":sum(r["pass"] and r["abstained"] for r in rows),
            "calls_with_tokens":sum(r["tokens"]>0 for r in rows),
            **{key:sum(r[key] for r in rows) for key in
               ("tokens","unsupported","lost","invalid","hit","abstained","should_abstain","unrelated","regression","gain")}}


def prepare(bank,folder):
    spec=json.loads((folder/"manifest.json").read_bytes())
    if digest(bank)!=spec["bank"]:
        raise ValueError("Bank mismatch")
    cases=json.loads(bank.read_bytes())
    arms={}
    receipts={}
    for arm in spec["arms"]:
        path=folder/(arm+".jsonl")
        receipt=json.loads((folder/(arm+".json")).read_bytes())
        if digest(path)!=receipt["sha256"]:
            raise ValueError("Receipt mismatch")
        raw=[json.loads(x) for x in path.read_bytes().splitlines()]
        validate(raw,cases,arm.startswith(("retain-","span-")))
        if receipt["tokens"]!=sum(r["tokens"] for r in raw):
            raise ValueError("Token mismatch")
        receipts[arm]=receipt
        arms[arm]=[classify(c,r) for c,r in zip(cases,raw,strict=True)]
    groups=defaultdict(dict)
    results={}
    for arm,rows in arms.items():
        buckets=defaultdict(list)
        for case,base,r in zip(cases,arms[BASE],rows,strict=True):
            r["regression"]=base["pass"] and not r["pass"]
            r["gain"]=r["pass"] and not base["pass"]
            buckets[case["category"]].append(r)
        for cat,batch in buckets.items():
            groups[cat][arm]=batch
        results[arm]=dict(summary(rows),categories={cat:summary(batch) for cat,batch in buckets.items()})
    if len({len(rows[BASE]) for rows in groups.values()})!=1:
        raise ValueError("Macro search requires balanced categories")
    bank={"schema":"athena.cases.v1","cases":[{"id":cat,"input":v} for cat,v in sorted(groups.items())]}
    return bank,{"manifest":spec,"receipts":receipts,"results":results,"scorer":digest(Path(__file__))}


def campaign(bank,folder,out,transfer=None):
    rows,report=prepare(bank,folder)
    out.mkdir(parents=True,exist_ok=True)
    if transfer is not None:
        # Never optimize on the transfer bank.
        frozen=json.loads(transfer.read_bytes())
        if frozen["manifest"]["bank"]==report["manifest"]["bank"] or any(
                frozen["manifest"][k]!=report["manifest"][k] for k in ("sources","model","engine","arms")):
            raise ValueError("Invalid transfer comparison")
        report.update(candidate=frozen["candidate"],source=digest(transfer),status="transfer")
    else:
        manifest={"schema":"athena.system.v1","system":"mnemosyne-route-development",
          "settings":{"arm":{"type":"choice","values":list(report["results"]),"default":BASE}},
          "score_command":["python","score.py"],"suggest_command":["python","score.py","suggest"],
          "tuning_cases":"cases.json","sealed_cases_env":"MNEMOSYNE_EXTERNAL_ONLY",
          "ledger":"proof.json","champion":"champion.json",
          "guardrails":{k:{"max_increase":0} for k in ("unsupported","lost","regression","invalid")},
          "limits":{"rounds":5,"candidates_per_round":4,"measurements":2000,"parallel":2,"timeout_seconds":20},
          "proof":{"repeats":2,"min_gain":.01,"alpha":.05,"max_proofs":1,"min_headroom":12}}
        for name,value in (("cases",rows),("athena",manifest)):
            p=out/(name+".json")
            if p.exists() and json.loads(p.read_bytes())!=value:
                raise ValueError("Changed study")
            atomic(p,value)
        cmd=out/"score.py"
        if cmd.exists() and digest(cmd)!=digest(HERE/"score.py"):
            raise ValueError("Changed adapter")
        shutil.copyfile(HERE/"score.py",cmd)
        run=out/"report.json"
        if not run.exists() or json.loads(run.read_bytes())["status"]!="finished":
            subprocess.run([sys.executable,"-m","athena","loop","tune","--manifest",str(out/"athena.json"),
                            "--ledger",str(out/"ledger.json"),"--output",str(run)],check=True)
        search=json.loads(run.read_bytes())
        if search["status"]!="finished":
            raise RuntimeError("Search paused")
        center,=(x for x in search["ranked"] if x["id"]==search["center_id"] and x["complete"])
        report.update(candidate=center["settings"]["arm"],status="development",
                      calls=search["measurements"],ledger=digest(out/"ledger.json"))
    path=out/"summary.json"
    if path.exists() and json.loads(path.read_bytes())!=report:
        raise ValueError("Retain prior history in a separate directory")
    atomic(path,report)
    print(report["status"],report["candidate"],{k:v["strict"] for k,v in report["results"].items()})


if __name__=="__main__":
    p=argparse.ArgumentParser()
    for name in ("bank","folder","out"):
        p.add_argument(name,type=Path)
    p.add_argument("--transfer",type=Path)
    args=p.parse_args()
    campaign(args.bank,args.folder,args.out,args.transfer)
