"""Resumable synthetic route experiment. No customer, proof or provider credentials."""
import argparse
from hashlib import sha256
import json
import os
from pathlib import Path
import subprocess
import sys
import time

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[2]
SEGMENT_MODES = ("segment", "modelsplit", "blend", "isolated", "joined", "preserved")
PLAN_MODES = ("planner", "cascade", "partition")
JOINT_MODES = ("joint", "probed")
GATED_MODES = ("gated", "repair")
INDEX_MODES = ("indexed", "indexedgate")
SCOPE_MODES = ("contrast", "scope")
BOUND_MODES = ("yearcheck", "bound")
ROLEBIND_MODES = ("rolebind",)
CACHE_MODES = ("cacheraw", "cachevote", "cachecheck")
CONDITIONAL_MODES = ("condraw", "condsplit", "condcount", "condrule", "condlearn", "scopeyear", "scopeorder", "timeverify", "timealign")
COUNT_MODES = ("countsyntax", "countmodel")
FACT_MODES = ("fact", "repeat", "linecpu", "repeatcpu", "factcpu", "softline", "softrepeat", "softfact", "relfixed", "relation", "openfixed", "openframe", "polarity", "dateblind", "dateaware", "parallel", "contrastive", "graphloose", "graphstrict", "nameguard", "entityfirst", "pathreader", "typedpath", "parsedpath", "parseonly", "idveto", "idstate", "idrelation", "idproof", "idedges", "edgeproof", "edgeclause", "discourse", "discproof", "turnedge", "turndisc", "slotmatch", "slotalign", "slotmerge", "prefnorm", "prefguard", "prefboth", "interspan", "intercheck", "interboth", "eventframe", "answergap", "eventagree", "adjunctgap", "eventbound", "calposition", "calformat", "calboth", "measnarrow", "measbroad", "measguard", "swcontrol", "swroute", "swverify", "fusefill", "fuseguard", "fuseparse", "focusclean", "focuscheck", "focusboth", "venuescope", "venueintro", "venueboth", "prefixrule", "prefixnb", "prefixsafe", "recordsource", "recorddate", "recordboth", "disputeveto", "disputescope", "disputegraph", "linecontrol", "linedate", "lineturn", "linestrict", "pairlex", "pairframe", "pairagree", "verblex", "verbframe", "verbagree", "refutescope", "refutecheck", "refuteboth", "rivalanchor", "rivalvalue", "rivalboth", "evtail", "evpolarity", "evboth", "sourcebase", "sourcecontext", "sourceguard", "sourceboth", "attrslots", "attralign", "attragree", "refguard", "refread", "refboth")
MODES = SEGMENT_MODES + PLAN_MODES + JOINT_MODES + GATED_MODES + INDEX_MODES + SCOPE_MODES + BOUND_MODES + ROLEBIND_MODES + CACHE_MODES + CONDITIONAL_MODES + COUNT_MODES + FACT_MODES + ("slot","span","transcript","provenance","atomic","extractive","decompose","router","eligible","compact","timegraph","proofreader","checker","compose","replay","arithmetic","minimal","grounded","local","hybrid","symbolic","statistical","neural")
def digest(p):
    return sha256(p.read_bytes()).hexdigest()


def atomic(path, data):
    temp = path.with_suffix(".part")
    temp.write_text(json.dumps(data,sort_keys=True,indent=2)+"\n",encoding="utf8")
    temp.replace(path)


def identity():
    files = [p for p in HERE.iterdir() if p.suffix in (".py",".ts") and
             not p.name.startswith("test_") and ".test." not in p.name and
             p.name not in ("score.py","campaign.py","sweep.py")]
    files += [ROOT/"package-lock.json", HERE.parent/"application.ts"]
    return {p.relative_to(ROOT).as_posix():digest(p) for p in files}


def validate(rows,cases,retain,mode=None):
    if len(rows)!=len(cases) or not rows:
        raise ValueError("Missing development outcomes")
    if len(set(c["id"] for c in cases)) != len(cases):
        raise ValueError("Duplicate case ID")
    for r,c in zip(rows,cases,strict=True):
        if r["id"] != c["id"] or r["retain"] is not retain or r["fallback"] or not r["checks"]["passagesValid"]:
            raise ValueError("Invalid route receipt")
        if r["coveredRequired"]["total"] != len(c["required"]) or not r["attempts"]:
            raise ValueError("Missing writer trace")
        if not isinstance(r["tokens"],int) or r["tokens"]<0 or r["ms"]<=0:
            raise ValueError("Invalid usage")
        if mode in GATED_MODES and (
            type(r.get("protocolRetries")) is not int
            or not 0 <= r["protocolRetries"] <= r["attempts"]
        ):
            raise ValueError("Invalid protocol retry count")


def run(bank, out, model_hash, arms):
    if not bank.is_file() or not model_hash or len(model_hash)!=64:
        raise ValueError("Require a synthetic bank and a model fingerprint")
    out.mkdir(parents=True,exist_ok=True)
    cases = json.loads(bank.read_bytes())
    spec = {"sources":identity(),"bank":digest(bank),"model":model_hash.lower(),
            "cases":len(cases),"arms":arms,
            "engine":subprocess.check_output(["git","rev-parse","HEAD:packages"],cwd=ROOT,text=True).strip()}
    manifest = out/"manifest.json"
    if manifest.exists():
        if json.loads(manifest.read_bytes())!=spec:
            raise ValueError("Inputs changed. Keep this checkpoint and create a new study.")
    else:
        atomic(manifest,spec)
    for arm in arms:
        name,sep,mode=arm.partition("-")
        if not sep or name not in ("stock","retain","span") or mode not in MODES:
            raise ValueError("Unknown configuration")
        if mode in SEGMENT_MODES + PLAN_MODES + JOINT_MODES + GATED_MODES + INDEX_MODES + SCOPE_MODES + BOUND_MODES + ROLEBIND_MODES + CACHE_MODES + CONDITIONAL_MODES + COUNT_MODES + FACT_MODES and name != "stock":
            raise ValueError("Reader comparisons require the stock judge")
        retain=name in ("retain","span")
        result=out/(arm+".jsonl")
        receipt=out/(arm+".json")
        if receipt.exists():
            if digest(result)!=json.loads(receipt.read_bytes())["sha256"]:
                raise ValueError("Changed predictions")
            continue
        if result.exists():
            result.rename(out/f"{arm}.interrupted-{time.time_ns()}.jsonl")
        cmd=["node","--import","tsx"]
        if retain:
            cmd.extend(["--import",f"./tests/mnemosyne/phase2/{name}-hook.ts"])
        cmd.extend(["tests/mnemosyne/phase2/route.ts",str(bank.resolve()),str(result.resolve()),mode])
        begin=time.monotonic()
        env=dict(os.environ,PYTHONUTF8="1")
        env.pop("MNEMOSYNE_PREMISES_LOADED",None)
        subprocess.run(cmd,cwd=ROOT,check=True,env=env)
        rows=[json.loads(line) for line in result.read_bytes().splitlines()]
        validate(rows,cases,retain,mode)
        if identity()!=spec["sources"] or digest(bank)!=spec["bank"]:
            raise ValueError("Retire this run because inputs changed")
        atomic(receipt,{"sha256":digest(result),"elapsed":time.monotonic()-begin,
                        "tokens":sum(r["tokens"] for r in rows),"count":len(rows)})
        print(arm,len(rows),flush=True)


if __name__=="__main__":
    p=argparse.ArgumentParser()
    p.add_argument("bank",type=Path)
    p.add_argument("out",type=Path)
    p.add_argument("model_hash")
    p.add_argument("arms",nargs="+")
    a=p.parse_args()
    run(a.bank,a.out,a.model_hash,a.arms)
