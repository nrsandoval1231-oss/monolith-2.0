"""Synthetic matched source-role diagnostic. Keep this bank outside reader inputs.

Each pair differs only in the role of the necessary evidence turns and its ID.
The question, answer, history text and evidence locations are otherwise fixed.
"""

import argparse
import json
import random
import sys


# Each row contains a category, evidence turns, question and reference answer.
# A turn may contain several sentences. All listed turns are necessary.
ROWS = (
    ("correction", ("The Cedar kiln inspection was booked for Thursday.",
                    "The inspector moved it to Saturday. Thursday is off the calendar."),
     "From what day to what day was the Cedar kiln inspection moved?", "Thursday to Saturday"),
    ("quantity", ("The first courier brought 17 linen rolls to Finch Hall.",
                  "A second courier left another 8 rolls there."),
     "How many linen rolls did the couriers bring to Finch Hall in total?", "25"),
    ("chain", ("At Alder Depot, Mira gives the seal to Tavi.",
               "Tavi carries that seal to the night custodian."),
     "Who receives the Alder Depot seal from Mira and takes it to the night custodian?", "Tavi"),
    ("elapsed", ("The Larch rehearsal started at 13:20.",
                 "It ended at 14:05."),
     "How long was the Larch rehearsal?", "45 minutes"),
    ("conditional", ("The Opal exhibit can open once Neri signs the checklist.",
                     "Neri signed the Opal checklist yesterday."),
     "Has the Opal exhibit's stated opening condition been met, and by whom?", "Yes, Neri signed the checklist."),
    ("scope", ("The Bracken permit covers outdoor stalls only.",
               "The indoor stalls need a different permit."),
     "Which stalls does the Bracken permit cover, and what do indoor stalls need?", "Outdoor stalls only; indoor stalls need a different permit."),
    ("difference", ("The Sable morning run packed 31 cartons.",
                    "The afternoon run packed 19 cartons."),
     "How many fewer cartons did the Sable afternoon run pack?", "12"),
    ("sequence", ("At Willow Fair, the tents go up before the wiring check.",
                  "The wiring check must finish before the lights come on."),
     "What must finish between tent setup and switching on the Willow Fair lights?", "The wiring check."),
    ("updated_chain", ("Pavel was going to hand the Quartz badge to Ines.",
                       "The plan changed. Pavel will give it directly to the registrar."),
     "Who was to receive the Quartz badge from Pavel, and who receives it now?", "Ines originally, then the registrar."),
    ("inventory", ("The Maple store had 26 lanterns on the shelf.",
                   "Six of those lanterns were set aside for repairs."),
     "How many Maple lanterns remain available?", "20"),
    ("reservation", ("The Elm room was requested for Monday, but the desk had not confirmed it.",
                     "The desk confirmed Wednesday for the Elm room instead."),
     "What day was requested for the Elm room and what day was confirmed?", "Monday was requested; Wednesday was confirmed."),
    ("assignment", ("Ada is responsible for the Finch Hall door code.",
                    "Bo will arrange the Finch Hall chairs."),
     "Who arranges the Finch Hall chairs and who handles its door code?", "Bo arranges chairs; Ada handles the door code."),
    ("correction", ("The first Juniper delivery slot was 10:00.",
                    "That slot was withdrawn. The replacement is 11:30."),
     "What were the original and replacement Juniper delivery times?", "10:00 and 11:30"),
    ("quantity", ("North Pier received 14 blue crates.",
                  "South Pier received 23 crates of the same shipment."),
     "How many crates did the shipment deliver to both piers?", "37"),
    ("chain", ("At Ash Station, Lio sends the packet to Rina.",
               "Rina forwards the packet to the archivist."),
     "Who receives the Ash Station packet from Lio and forwards it to the archivist?", "Rina"),
    ("elapsed", ("The Slate tour began at 15:10.",
                 "The guide finished the tour at 16:25."),
     "How long did the Slate tour take?", "75 minutes"),
    ("conditional", ("The Hazel shipment stays sealed until Orla approves the release.",
                     "Orla has yet to approve the release."),
     "What is the Hazel shipment's opening condition and has it been met?", "Orla must approve the release; she has not yet done so."),
    ("scope", ("The Birch agreement includes transport for tools.",
               "Transport for people is expressly excluded."),
     "What transport does the Birch agreement include and what does it exclude?", "It includes tools and excludes people."),
    ("difference", ("The first Copper count found 42 labels.",
                    "The second Copper count found 27 labels."),
     "How many more labels did the first Copper count find?", "15"),
    ("sequence", ("At Reed House, the floor dries after washing.",
                  "Furniture may be moved in only once the floor is dry."),
     "What must happen after washing and before moving furniture into Reed House?", "The floor must dry."),
    ("updated_chain", ("Suri planned to send the Flint folder to Hal.",
                       "Instead, Suri will send the folder to the records clerk."),
     "Who was to receive the Flint folder from Suri, and who will receive it instead?", "Hal originally, then the records clerk."),
    ("inventory", ("The Ash cabinet held 35 spare hooks.",
                   "Nine of those hooks have been reserved for the annex."),
     "How many Ash cabinet hooks remain unreserved?", "26"),
    ("reservation", ("The team asked for the Pearl room on Friday. No booking was confirmed.",
                     "The room desk confirmed Sunday instead."),
     "What day was requested for the Pearl room and what day was confirmed?", "Friday was requested; Sunday was confirmed."),
    ("assignment", ("Edda looks after the Moss gate key.",
                    "Hugo will arrange the Moss benches."),
     "Who arranges the Moss benches and who has its gate key?", "Hugo arranges benches; Edda has the key."),
)


def generate(seed=1, count=24):
    """Return count pairs as a flat challenge-compatible list."""
    if not 1 <= count <= len(ROWS):
        raise ValueError(f"count must be between 1 and {len(ROWS)}")
    rows = list(ROWS)
    random.Random(seed).shuffle(rows)
    cases = []
    for index, (category, evidence, question, expected) in enumerate(rows[:count]):
        for role in ("user", "assistant"):
            history = [
                {"capturedAt": "2026-05-01T09:00:00Z", "turns": [
                    {"role": "user", "content": "The stationery order can wait until next week."},
                    {"role": role, "content": evidence[0]},
                ]},
                {"capturedAt": "2026-05-06T09:00:00Z", "turns": [
                    {"role": role, "content": evidence[1]},
                    {"role": "assistant", "content": "The office printer is available again."},
                ]},
            ]
            cases.append({"id": f"role-pairs-{seed}-{index:02d}-{role}",
                          "category": category, "question": question, "history": history,
                          "expected": expected,
                          "required": [{"session": 0, "turn": 1}, {"session": 1, "turn": 0}]})
    return cases


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--seed", type=int, default=1)
    parser.add_argument("--count", type=int, default=24, help="number of matched pairs")
    args = parser.parse_args()
    try:
        cases = generate(args.seed, args.count)
    except ValueError as exc:
        parser.error(str(exc))
    sys.stdout.buffer.write((json.dumps(cases, ensure_ascii=False) + "\n").encode("utf-8"))


if __name__ == "__main__":
    main()
