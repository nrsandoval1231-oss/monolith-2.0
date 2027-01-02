"""Fresh synthetic development conversations. No production data or reader imports."""

import argparse
import json
import random
import sys

KINDS = ("assignment", "correction", "attribution", "quantity", "difference",
         "elapsed", "conditional", "chain", "sequence", "ambiguity", "missing",
         "scope", "inventory", "reservation", "speaker", "approval", "updated_chain")

# Each scene supplies a different setting, objects and units. Questions refer to
# the actual dialogue, while unrelated exchanges deliberately share vocabulary.
SCENES = (
    ("Harbor exhibit", "Nell", "Omar", "display panels", "panels", "dock pass"),
    ("Orchard survey", "Priya", "Cal", "sample trays", "trays", "field permit"),
    ("Winter concert", "Gus", "Mei", "music stands", "stands", "stage key"),
    ("River archive", "Lena", "Sam", "storage boxes", "boxes", "reading badge"),
    ("Desert clinic", "Ivo", "Ruth", "folding screens", "screens", "entry pass"),
    ("Museum tour", "Esme", "Noel", "headsets", "headsets", "gallery key"),
    ("Garden fair", "Asha", "Ben", "plant pots", "pots", "stall permit"),
    ("Film workshop", "June", "Tariq", "tripods", "tripods", "studio key"),
)


def dialogue(kind, scene, rng):
    place, a, b, item, unit, access = scene
    n = rng.randint(12, 39)
    m = rng.randint(2, 8)
    old, new = "Tuesday", "Friday"
    # Each entry has two necessary turns in separate sessions unless noted.
    # Roles are part of the evidence for speaker/attribution questions.
    cases = {
        "assignment": (f"For {place}, {a} is handling the {access}.",
                       f"I'll have {b} arrange the {item} for {place}.",
                       f"Who is arranging the {item} for {place}, and who handles the {access}?",
                       f"{b} arranges the {item}; {a} handles the {access}."),
        "correction": (f"The {place} pickup is pencilled in for {old}.",
                       f"Correction for {place}: move the pickup to {new}.",
                       f"What is the corrected pickup day for {place}?",
                       new),
        "attribution": (f"{a} told me the {place} entrance is on the east side.",
                        f"{b} says the {place} entrance has a ramp.",
                        f"Who reported the ramp at {place}, and who reported the entrance location?",
                        f"{b} reported the ramp; {a} reported the east-side entrance."),
        "quantity": (f"We packed {n} {unit} for {place}.",
                     f"The second {place} shipment contains {m} {unit}.",
                     f"How many {unit} were in the two {place} shipments together?",
                     str(n + m)),
        "difference": (f"The morning {place} count was {n} {unit}.",
                       f"Afternoon at {place}: only {m} {unit}.",
                       f"How many fewer {unit} were counted in the afternoon at {place}?",
                       str(n - m)),
        "elapsed": (f"The {place} briefing began at 09:15.",
                    f"At 10:45 the {place} briefing wrapped up.",
                    f"How long did the {place} briefing last?",
                    "90 minutes"),
        "conditional": (f"For {place}, we can collect the {item} only after {a} signs the release.",
                        f"{a} has signed the release for {place}.",
                        f"Has the stated condition for collecting the {place} {item} been met?",
                        f"Yes, {a} signed the release."),
        "chain": (f"For {place}, {a} passes the {access} to {b}.",
                  f"{b} then hands the {place} {access} to the coordinator.",
                  f"Through whom does the {place} {access} reach the coordinator?",
                  f"{b}, after receiving it from {a}."),
        "sequence": (f"At {place}, unpack the {item} before the safety briefing.",
                     f"The safety briefing at {place} must finish before the doors open.",
                     f"What has to happen between unpacking and opening the doors at {place}?",
                     "The safety briefing must finish."),
        "ambiguity": (f"There are two {a}s on the {place} roster, one at the desk and one on site.",
                      f"The note just says '{a} has the {access}' for {place}.",
                      f"Which of the two {a}s has the {place} {access}?",
                      None),
        "missing": (f"The {place} team requested {n} {unit}.",
                    f"The supplier acknowledged the {place} request without giving a delivery date.",
                    f"On what date will the {place} {unit} arrive?", None),
        "scope": (f"The {place} permit covers the courtyard only.",
                  "The indoor room requires a separate permit.",
                  f"Does the {place} permit cover the indoor room?",
                  "No, it covers only the courtyard."),
        "inventory": (f"For {place}, {n} {unit} were on the shelf.",
                      f"We set aside {m} {unit} from that {place} shelf for repairs.",
                      f"How many {unit} remain available from the {place} shelf?",
                      str(n - m)),
        "reservation": (f"I requested a {place} slot for {old}; the desk has not confirmed it.",
                         f"The desk confirmed the {place} slot for {new} instead.",
                         f"Which day is confirmed for {place}?",
                         new),
        "speaker": (f"My suggestion for {place} is to label the {item} in blue.",
                    f"I'll put the blue-label suggestion on the {place} agenda.",
                    f"Who suggested blue labels for the {place} {item}?",
                    "The user"),
        "approval": (f"I proposed using the north entrance for {place}.",
                     f"The {place} committee rejected the north entrance proposal.",
                     f"Did the committee approve the north entrance for {place}?",
                     "No, it rejected the proposal."),
        "updated_chain": (f"For {place}, {a} was to give the {access} to {b}.",
                          f"Change for {place}: {a} will give the {access} directly to the coordinator.",
                          f"Who now receives the {place} {access} from {a}?",
                          "The coordinator."),
    }
    # Alternate voices and sentence structures independently of the scene.
    alternates = {
        "assignment": (f"{a} took responsibility for the {access} at {place}.",
                       f"{b} will arrange the {item} for {place}."),
        "correction": (f"Put {place} pickup down for {old} for now.",
                       f"Scratch that. {place} pickup is now {new}."),
        "attribution": (f"According to {a}, the entrance at {place} faces east.",
                        f"Just heard from {b} that the {place} entrance has a ramp."),
        "quantity": (f"First {place} shipment: {n} {unit}.",
                     f"Add the second shipment of {m} {unit} for {place}."),
        "difference": (f"We counted {n} {unit} at {place} this morning.",
                       f"Today's afternoon count at {place} came to {m} {unit}."),
        "elapsed": (f"Start time for the {place} briefing was 09:15.",
                    f"We finished the {place} briefing at 10:45 sharp."),
        "conditional": (f"Hold the {place} {item} until {a} signs the release.",
                        f"Good news for {place}: {a} signed the release."),
        "chain": (f"{a} is giving {b} the {place} {access}.",
                  f"From there, {b} passes the {place} {access} to the coordinator."),
        "sequence": (f"Unpacking the {place} {item} comes before the safety briefing.",
                     f"Only open the {place} doors after the safety briefing ends."),
        "ambiguity": (f"The {place} roster lists two people named {a}, one at the desk and one on site.",
                      f"All the {place} note says is '{a} has the {access}.'"),
        "missing": (f"Request sent for {n} {unit} for {place}.",
                    f"The supplier replied about {place} but left the delivery date blank."),
        "scope": (f"Courtyard use only on the {place} permit.",
                  "For the indoor room we need another permit."),
        "inventory": (f"There were {n} {unit} on the {place} shelf.",
                      f"Of those, {m} {unit} are now set aside for repairs."),
        "reservation": (f"Trying to book {place} for {old}; no confirmation yet.",
                        f"Confirmed for {new}: the {place} slot."),
        "speaker": (f"Could we label the {place} {item} in blue? That's my suggestion.",
                    f"I'll add that blue-label suggestion to the {place} agenda."),
        "approval": (f"I'd like the north entrance used for {place}.",
                     f"Committee decision for {place}: north entrance proposal rejected."),
        "updated_chain": (f"The plan was for {a} to pass the {place} {access} to {b}.",
                          f"Revised plan for {place}: {a} gives the {access} straight to the coordinator."),
    }
    first, second, question, expected = cases[kind]
    if rng.randrange(2):
        first, second = alternates[kind]
    return first, second, question, expected


def generate(seed, count):
    if count < 1:
        raise ValueError("count must be positive")
    rng = random.Random(seed)
    kinds = list(KINDS)
    rng.shuffle(kinds)
    scenes = {}
    for kind in kinds:
        scenes[kind] = list(SCENES)
        rng.shuffle(scenes[kind])
    result = []
    for i in range(count):
        kind = kinds[i % len(kinds)]
        scene = scenes[kind][(i // len(kinds)) % len(SCENES)]
        first, second, question, expected = dialogue(kind, scene, rng)
        place = scene[0]
        # Similar but unrelated material is never cited. Put it both before and
        # after the target so chronology alone cannot identify evidence.
        other = rng.choice([s for s in SCENES if s != scene])
        distractor = f"For {other[0]}, {other[1]} is checking the {other[4]} tomorrow."
        extra = f"The {other[0]} desk still has the {other[5]}; no pickup was arranged."
        role = "assistant" if kind in ("attribution", "chain", "elapsed") else "user"
        history = [
            {"capturedAt": "2026-04-03T09:00:00Z", "turns": [
                {"role": "user", "content": distractor},
                {"role": role, "content": first},
                {"role": "assistant" if role == "user" else "user",
                 "content": f"Separately, the {place} refreshments arrive on Monday."}]},
            {"capturedAt": "2026-04-08T09:00:00Z", "turns": [
                {"role": "user" if kind == "speaker" else "assistant", "content": second},
                {"role": "user", "content": extra}]},
        ]
        # The speaker question requires only the original suggestion. The
        # current-state correction and reservation questions only need the update.
        refs = [{"session": 0, "turn": 1}, {"session": 1, "turn": 0}]
        if kind == "speaker":
            refs = refs[:1]
        elif kind in ("correction", "reservation", "approval", "updated_chain"):
            refs = refs[1:]
        elif kind == "scope":
            refs = refs[:1]
        # Missing and ambiguous cases still require both relevant evidence turns.
        result.append({"id": f"challenge-{seed}-{i:04d}", "category": kind,
                       "question": question, "history": history,
                       "expected": expected, "required": refs})
    return result


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--seed", type=int, default=1)
    parser.add_argument("--count", type=int, default=51)
    args = parser.parse_args()
    if args.count < 1:
        parser.error("--count must be positive")
    sys.stdout.buffer.write((json.dumps(generate(args.seed, args.count), ensure_ascii=False)
                             + "\n").encode("utf-8"))


if __name__ == "__main__":
    main()
