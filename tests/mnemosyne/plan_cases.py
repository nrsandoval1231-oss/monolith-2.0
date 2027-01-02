"""Crossed, exposed synthetic development cases for two-claim planning."""

import argparse
import json
import random
import sys
from pathlib import Path

# Each fact holds a direct question, noun phrase, indirect clause, source,
# answer span and superseded span. All values are synthetic.
ROWS = (
    ("Velvet kiosk",
     ("Who manages Velvet kiosk?", "the manager of Velvet kiosk", "who manages Velvet kiosk", "Mira manages Velvet kiosk.", "Mira", "Nora"),
     ("When does Velvet kiosk open?", "the opening time of Velvet kiosk", "when Velvet kiosk opens", "Velvet kiosk opens at seven.", "seven", "eight")),
    ("Juniper observatory",
     ("Where is Juniper observatory located?", "the location of Juniper observatory", "where Juniper observatory is located", "Juniper observatory stands on Flint ridge.", "Flint ridge", "Slate ridge"),
     ("Who maintains Juniper observatory?", "the maintainer of Juniper observatory", "who maintains Juniper observatory", "Elian maintains Juniper observatory.", "Elian", "Darin")),
    ("Willow kiln",
     ("What fuel powers Willow kiln?", "the fuel for Willow kiln", "what fuel powers Willow kiln", "Willow kiln burns peat.", "peat", "coal"),
     ("When was Willow kiln inspected?", "the inspection day of Willow kiln", "when Willow kiln was inspected", "Willow kiln was inspected on Friday.", "Friday", "Monday")),
    ("Copper archive",
     ("Who indexed Copper archive?", "the indexer of Copper archive", "who indexed Copper archive", "Iona indexed Copper archive.", "Iona", "Vera"),
     ("Where is Copper archive stored?", "the storage location of Copper archive", "where Copper archive is stored", "Copper archive is stored in Bay room.", "Bay room", "Dock room")),
    ("Thistle pump",
     ("What powers Thistle pump?", "the power source of Thistle pump", "what powers Thistle pump", "Thistle pump runs on steam.", "steam", "water"),
     ("Who installed Thistle pump?", "the installer of Thistle pump", "who installed Thistle pump", "Olin installed Thistle pump.", "Olin", "Evan")),
    ("Ivory ferry",
     ("Where does Ivory ferry dock?", "the dock of Ivory ferry", "where Ivory ferry docks", "Ivory ferry docks at Birch pier.", "Birch pier", "Cedar pier"),
     ("When does Ivory ferry depart?", "the departure time of Ivory ferry", "when Ivory ferry departs", "Ivory ferry departs at noon.", "noon", "dusk")),
)

STYLES = ("direct", "coordinated", "indirect", "compact")


def generate(seed):
    cases = [(i, style, missing) for i in range(len(ROWS))
             for style in STYLES for missing in (False, True)]
    random.Random(seed).shuffle(cases)
    bank, labels = [], []
    for index, (scenario, style, missing) in enumerate(cases):
        entity, *facts = ROWS[scenario]
        order = (0, 1) if scenario % 2 == 0 else (1, 0)
        session_order = (1, 0) if scenario in (0, 1) else (0, 1)
        missing_index = (0, 0, 0, 0, 1, 1)[scenario]
        missing_fact = missing_index if missing else None
        corrected_fact = 1 - missing_index if scenario < 3 else None
        history, refs, sources = [], [None, None], [None, None]
        for session, k in enumerate(session_order):
            _, _, _, source, value, old = facts[k]
            role = "user" if (scenario + k + (scenario == 2)) % 2 == 0 else "assistant"
            turns = [
                {"role": "user", "content": f"Open the record for {entity}."},
                {"role": "assistant", "content": "I have the record open."},
            ]
            if k == corrected_fact:
                turns.append({"role": role, "content": source.replace(value, old)})
                turns.append({"role": "user", "content": "Please correct that earlier entry."})
            if k == missing_fact:
                source = f"The {entity} record does not specify this detail."
            turns.append({"role": role, "content": source})
            refs[k] = {"session": session, "turn": len(turns) - 1}
            sources[k] = source
            turns.append({"role": "assistant", "content": "The record is now filed."})
            history.append({"capturedAt": f"2026-09-{10 + session:02d}T10:00:00Z", "turns": turns})
        first, second = (facts[k] for k in order)
        question = {
            "direct": f"{first[0]} {second[0]}",
            "coordinated": f"Please give me {first[1]} and {second[1]}.",
            "indirect": f"Could you tell me {first[2]} and {second[2]}?",
            "compact": f"For {entity}, I need two details: {first[1]}; {second[1]}.",
        }[style]
        ident = f"plan-{seed}-{index:04d}"
        bank.append({"id": ident, "category": "multi_claim_planning", "question": question,
                     "history": history, "expected": None if missing else " ".join(sources[k] for k in order),
                     "required": [refs[k] for k in order]})
        labels.append({"id": ident, "scenario": scenario, "style": style,
                       "answerability": "missing" if missing else "answerable",
                       "fact_order": list(order), "claims": [
                           {"value": None if k == missing_fact else facts[k][4], **refs[k]}
                           for k in order]})
    return bank, labels


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--seed", type=int, default=935022)
    parser.add_argument("--labels", type=Path, required=True)
    args = parser.parse_args()
    bank, labels = generate(args.seed)
    args.labels.write_text(json.dumps(labels, ensure_ascii=False) + "\n", encoding="utf-8")
    sys.stdout.buffer.write((json.dumps(bank, ensure_ascii=False) + "\n").encode("utf-8"))


if __name__ == "__main__":
    main()
