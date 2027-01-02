"""Matched synthetic identity assertions with sentence-level qualifications."""
from copy import deepcopy
import json

PAIRS = (
    ("Larch", "Myrtle", "project", "Tessa", "forty"),
    ("Opal", "Quartz", "facility", "Eli", "sixty"),
    ("Sage", "Topaz", "trial", "Lina", "eighteen"),
    ("Umber", "Vale", "program", "Ravi", "twenty"),
)


def cases(explicit=False):
    """Construct matched proposals without consulting any reader."""
    rows = []
    for name, alias, kind, leader, amount in PAIRS:
        assertion = f"The {name} {kind} is also known as the {alias} {kind}."
        variants = (
            ("valid", assertion, True),
            ("unrelated", assertion + " If the merger completes, the annex opens.", True),
            ("conditional", assertion + " This identification is conditional on the merger completing.", False),
            ("retracted", assertion + " This identification was withdrawn.", False),
            ("uncertain", assertion + " This identification remains uncertain.", False),
            ("reaffirmed", assertion + " This identification was withdrawn. "
             + f"The identity of the {name} {kind} and the {alias} {kind} is confirmed again.", True),
        )
        for condition, declaration, active in variants:
            facts = [f"{leader} led the {alias} {kind}.",
                     f"The {alias} {kind} count was {amount}."]
            if explicit:
                facts[1] = f"The {alias} {kind} recorded {amount} samples."
            lines = [dict(text=t, date="2025-07-19", speaker=s)
                     for t, s in zip([declaration, *facts], ["user", "assistant", "assistant"])]
            proposal = dict(answer="; ".join(facts), evidence=[0, 1, 2], tokens=0,
                            countTrace=dict(count=2, tokens=0, invalid=False),
                            bindings=[dict(text=fact, evidence=[0, i])
                                      for i, fact in enumerate(facts, 1)])
            rows.append(dict(id=f"{name.casefold()}-{condition}", kind=condition,
                             active=active, question=(f"For the {name} {kind}, who led it and how many samples did it record?"
                                                    if explicit else f"For the {name} {kind}, give the leader and the count."),
                             lines=lines, proposal=proposal))
    return rows


def run(explicit=False):
    """Run supplied-proof and route readers separately on the same source lines."""
    from clause_verifier import validate_clauses
    from reader import run as read

    return [{**case, "result": validate_clauses(case["question"], case["lines"],
                                               deepcopy(case["proposal"])),
             "reader": read("discourse", case["question"], deepcopy(case["lines"])),
             "verified": read("discproof", case["question"], deepcopy(case["lines"]))}
            for case in cases(explicit)]


if __name__ == "__main__":
    import sys
    print(json.dumps(run("--explicit" in sys.argv), ensure_ascii=False, sort_keys=True))
