"""Supplied-proof counterexamples for the independent identity verifier."""
import json

PAIRS = (
    ("Aster", "Bracken", "project", "Neri", "forty"),
    ("Cedar", "Dahlia", "facility", "Sela", "sixty"),
    ("Elm", "Flint", "trial", "Toma", "eighteen"),
    ("Garnet", "Haven", "program", "Inez", "twenty"),
)


def cases():
    """Construct literal proposals without consulting a reader."""
    rows = []
    for a, b, kind, leader, amount in PAIRS:
        left, right = f"the {a} {kind}", f"the {b} {kind}"
        forms = (
            ("unconditional", f"The {a} {kind} is also known as {right}.", True),
            ("conditional", f"The {a} {kind} is also known as {right} only if the merger completes.", False),
            ("antecedent", f"If the merger completes, {left} is also known as {right}.", False),
            ("speculative", f"It is rumored that {left} is also known as {right}.", False),
            ("denied", f"It is false that {left} is also known as {right}.", False),
            ("unrelated_condition", f"The {a} {kind} is also known as {right}. "
             "If the merger completes, the Quill Annex opens.", True),
        )
        for condition, declaration, active in forms:
            facts = [f"{leader} led {right}.", f"The {b} {kind} count was {amount}."]
            lines = [dict(text=t, date="2025-05-12", speaker=s)
                     for t, s in zip([declaration, *facts], ["user", "assistant", "assistant"])]
            proposal = dict(answer="; ".join(facts), evidence=[0, 1, 2], tokens=0,
                            countTrace=dict(count=2, tokens=0, invalid=False),
                            bindings=[dict(text=fact, evidence=[0, i])
                                      for i, fact in enumerate(facts, 1)])
            rows.append(dict(id=f"{a.casefold()}-{condition}", kind=condition,
                             question=f"For {left}, give the leader and the count.",
                             lines=lines, proposal=proposal, active=active))
    return rows


def run():
    from copy import deepcopy
    from proof_veto import validate_proof

    import sys
    from clause_verifier import validate_clauses
    verifier = validate_clauses if "--clauses" in sys.argv else validate_proof
    return [{**case, "result": verifier(case["question"], case["lines"],
                                               deepcopy(case["proposal"]))}
            for case in cases()]


if __name__ == "__main__":
    print(json.dumps(run(), ensure_ascii=False, sort_keys=True))
