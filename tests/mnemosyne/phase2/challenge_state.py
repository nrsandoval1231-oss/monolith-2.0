"""Matched synthetic identity-state challenges for offline component testing."""
import json


PAIRS = (
    ("Aster", "Bracken", "project", "Neri", "forty"),
    ("Cedar", "Dahlia", "facility", "Sela", "sixty"),
    ("Elm", "Flint", "trial", "Toma", "eighteen"),
    ("Garnet", "Haven", "program", "Inez", "twenty"),
)


def cases():
    """Return complete cases with ground truth independent of any reader."""
    result = []
    for a, b, kind, leader, count in PAIRS:
        left, right = f"{a} {kind}", f"{b} {kind}"
        identity = f"The {left} is also known as the {right}."
        denied = f"The {left} is not the {right}. The identity claim was false."
        retracted = f"The claim that the {left} is the {right} was withdrawn."
        hedge = f"It is uncertain whether the {left} is the {right}."
        restored = f"The identity of the {left} and the {right} is confirmed again."
        unrelated = f"The claim that the Juniper {kind} is the Quill {kind} was withdrawn."
        facts = [
            f"{leader} was the leader of the {right}.",
            f"The {right} count was {count}.",
        ]
        # Each event is a separate source unless the case deliberately puts
        # the denial or retraction in the original assertion's paragraph.
        variants = (
            ("valid", [(identity, 2)], True, [0]),
            ("denied", [(identity + " " + denied, 2)], False, []),
            ("retracted", [(identity + " " + retracted, 2)], False, []),
            ("older_denial", [(identity, 3), (denied, 1)], True, [0]),
            ("unrelated", [(identity, 2), (unrelated, 3)], True, [0]),
            ("hedged", [(identity + " " + hedge, 2)], False, []),
            ("restored", [(identity, 1), (retracted, 2), (restored, 3)], True, [2]),
        )
        for condition, events, active, proof in variants:
            lines = [
                dict(text=text, date=f"2025-04-{day:02d}", speaker="user")
                for text, day in events
            ]
            offset = len(lines)
            lines.extend(dict(text=text, date="2025-04-04", speaker="assistant") for text in facts)
            result.append(dict(
                id=f"{a.casefold()}-{condition}", kind=condition,
                question=f"For the {left}, give the leader and the count.",
                lines=lines, active=active,
                expected_citations=sorted(proof + [offset, offset + 1]) if active else [],
            ))
    return result


if __name__ == "__main__":
    print(json.dumps(cases(), ensure_ascii=False, sort_keys=True))
