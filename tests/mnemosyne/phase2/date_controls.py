"""Run the unmodified source-only controls separately from route measurements."""
import json
from pathlib import Path
import sys

from reader import run


def evaluate(rows, modes):
    cases = [r["case"] for r in rows if r["mode"] == "rolebind"]
    if len(cases) != 16 or len({c["question"] for c in cases}) != 16:
        raise ValueError("Expected the frozen 16 single requests")
    return {mode: [run(mode, c["question"], c["lines"]) for c in cases] for mode in modes}


if __name__ == "__main__":
    modes = (("dateaware", "parallel", "contrastive") if "--parallel" in sys.argv
             else ("openframe", "dateblind", "dateaware"))
    if "--graph" in sys.argv:
        modes = ("contrastive", "graphloose", "graphstrict")
    if "--entity" in sys.argv:
        modes = ("graphstrict", "nameguard", "entityfirst")
    if "--bridge" in sys.argv:
        modes = ("graphstrict", "entityfirst", "pathreader")
    if "--classes" in sys.argv:
        modes = ("pathreader", "typedpath", "parsedpath")
    if "--factor" in sys.argv:
        modes = ("pathreader", "parseonly", "parsedpath")
    if "--state" in sys.argv:
        modes = ("parsedpath", "idveto", "idstate")
    if "--revision" in sys.argv:
        modes = ("idstate", "idveto", "idrelation")
    if "--notice" in sys.argv:
        modes = ("idrelation", "idproof", "idedges", "edgeproof")
    if "--clause" in sys.argv:
        modes = ("idedges", "edgeclause", "discourse", "discproof")
    if "--turn" in sys.argv:
        modes = ("idedges", "turnedge", "discourse", "turndisc")
    if "--reference" in sys.argv:
        modes = ("discourse", "refguard", "refread", "refboth")
    if "--assignment" in sys.argv:
        modes = ("discourse", "slotmatch", "slotalign", "slotmerge")
    if "--preface" in sys.argv:
        modes = ("slotalign", "prefnorm", "prefguard", "prefboth")
    if "--inter" in sys.argv:
        modes = ("slotalign", "interspan", "intercheck", "interboth")
    if "--events" in sys.argv:
        modes = ("interspan", "eventframe", "answergap", "eventagree")
    if "--adjunct" in sys.argv:
        modes = ("answergap", "eventframe", "adjunctgap", "eventbound")
    if "--calendar" in sys.argv:
        modes = ("adjunctgap", "calposition", "calformat", "calboth")
    if "--measure" in sys.argv:
        modes = ("calboth", "measnarrow", "measbroad", "measguard")
    if "--switch" in sys.argv:
        modes = ("measnarrow", "swcontrol", "swroute", "swverify")
    if "--fusion" in sys.argv:
        modes = ("measnarrow", "fusefill", "fuseguard", "fuseparse")
    if "--focus" in sys.argv:
        modes = ("measnarrow", "focusclean", "focuscheck", "focusboth")
    if "--venue" in sys.argv:
        modes = ("focusboth", "venuescope", "venueintro", "venueboth")
    if "--prefix" in sys.argv:
        modes = ("venuescope", "prefixrule", "prefixnb", "prefixsafe")
    if "--record" in sys.argv:
        modes = ("venuescope", "recordsource", "recorddate", "recordboth")
    if "--dispute" in sys.argv:
        modes = ("recordboth", "disputeveto", "disputescope", "disputegraph")
    if "--lineage" in sys.argv:
        modes = ("linecontrol", "linedate", "lineturn", "linestrict")
    if "--pair" in sys.argv:
        modes = ("disputescope", "pairlex", "pairframe", "pairagree")
    if "--verb" in sys.argv:
        modes = ("disputescope", "verblex", "verbframe", "verbagree")
    if "--refute" in sys.argv:
        modes = ("verblex", "refutescope", "refutecheck", "refuteboth")
    if "--rival" in sys.argv:
        modes = ("verblex", "rivalanchor", "rivalvalue", "rivalboth")
    if "--evidence" in sys.argv:
        modes = ("verblex", "evtail", "evpolarity", "evboth")
    if "--source" in sys.argv:
        modes = ("sourcebase", "sourcecontext", "sourceguard", "sourceboth")
    if "--attribute" in sys.argv:
        modes = ("sourceboth", "attrslots", "attralign", "attragree")
    print(json.dumps(evaluate(map(json.loads, Path(sys.argv[1]).read_bytes().splitlines()), modes),
                     sort_keys=True))
