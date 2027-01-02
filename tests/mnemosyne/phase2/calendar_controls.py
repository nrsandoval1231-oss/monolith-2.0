"""Compare calendar variants on synthetic role probes without label access in readers."""
import json

from calendar_probes import cases
from reader import run


if __name__ == "__main__":
    modes = ("adjunctgap", "calposition", "calformat", "calboth")
    import sys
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
    if "--extra" in sys.argv:
        from focus_probes import cases
    if "--granularity" in sys.argv:
        from record_probes import cases
    if "--status" in sys.argv:
        from dispute_probes import cases
    print(json.dumps([dict(case, replies={mode: run(mode, case["question"], case["lines"])
                                         for mode in modes}) for case in cases()], sort_keys=True))
