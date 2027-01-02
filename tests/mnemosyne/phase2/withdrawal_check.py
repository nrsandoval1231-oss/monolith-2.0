"""Counterfactual component probe for a once-valid identity assertion."""
import json

from reader import run


def probes():
    for name, alias, kind in (("Aster", "Bracken", "project"), ("Juniper", "Quill", "trial"),
                              ("Hearth", "Inlet", "program")):
        question = f"For the {name} {kind}, give the leader and the count."
        fact = [f"Neri was the leader of the {alias} {kind}.", f"The {alias} {kind} count was forty."]
        identity = f"The {name} {kind} is also known as the {alias} {kind}."
        withdrawn = (f"Correction: the {name} {kind} and the {alias} {kind} are different {kind}s. "
                     "The earlier identity claim was withdrawn.")
        for state, texts in (("valid", [identity] + fact), ("withdrawn", [identity] + fact + [withdrawn]),
                             ("unrelated", [identity] + fact + ["Correction: the hall is closed."])):
            lines = [dict(text=t, date="", speaker="") for t in texts]
            for mode in ("typedpath", "parsedpath"):
                yield dict(mode=mode, name=name, question=question, state=state, lines=lines,
                           result=run(mode, question, lines))


if __name__ == "__main__":
    print(json.dumps(list(probes()), sort_keys=True))
