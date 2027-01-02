"""Synthetic crossover with one out-of-scope qualifier in missing cases."""
import argparse
import json
import random
import sys
from pathlib import Path

# Entity, alternate entity, two fact frames, answers, alternate year.
ROWS = (
    ("Birch bell casting", "Alder bell casting",
     ("Who supervised {e} in 2024?", "the supervisor of {e} in 2024", "who supervised {e} in 2024", "{v} supervised {e} in {y}.", "Rosa"),
     ("What alloy did {e} use in 2024?", "the alloy used by {e} in 2024", "what alloy {e} used in 2024", "{e} used {v} in {y}.", "bronze")),
    ("Poppy dye workshop", "Iris dye workshop",
     ("Where was {e} held in 2024?", "the venue for {e} in 2024", "where {e} was held in 2024", "{e} took place in {v} in {y}.", "Hall B"),
     ("Who taught {e} in 2024?", "the instructor for {e} in 2024", "who taught {e} in 2024", "{v} taught {e} in {y}.", "Emil")),
    ("Cedar paper run", "Spruce paper run",
     ("How thick was the paper from {e} in 2024?", "the paper thickness of {e} in 2024", "how thick the paper from {e} was in 2024", "The paper from {e} measured {v} in {y}.", "two millimeters"),
     ("Who checked {e} in 2024?", "the inspector of {e} in 2024", "who checked {e} in 2024", "{v} checked {e} in {y}.", "Tara")),
    ("Sable comet display", "Ochre comet display",
     ("Which room housed {e} in 2024?", "the room for {e} in 2024", "which room housed {e} in 2024", "{e} occupied {v} in {y}.", "Gallery A"),
     ("Who curated {e} in 2024?", "the curator of {e} in 2024", "who curated {e} in 2024", "{v} curated {e} in {y}.", "Marek")),
    ("Hazel reed harvest", "Juniper reed harvest",
     ("What tool was used for {e} in 2024?", "the tool used for {e} in 2024", "what tool was used for {e} in 2024", "Workers used {v} for {e} in {y}.", "a sickle"),
     ("Who led {e} in 2024?", "the leader of {e} in 2024", "who led {e} in 2024", "{v} led {e} in {y}.", "Dina")),
    ("Pearl kite meet", "Coral kite meet",
     ("Where did {e} occur in 2024?", "the site of {e} in 2024", "where {e} occurred in 2024", "{e} occurred at {v} in {y}.", "Lake field"),
     ("Who judged {e} in 2024?", "the judge of {e} in 2024", "who judged {e} in 2024", "{v} judged {e} in {y}.", "Omar")),
)
STYLES = ("direct", "coordinated", "indirect", "compact")


def generate(seed):
    cells = [(i, style, missing) for i in range(6) for style in STYLES for missing in (False, True)]
    random.Random(seed).shuffle(cells)
    bank, labels = [], []
    for index, (scenario, style, missing) in enumerate(cells):
        entity, neighbor, *facts = ROWS[scenario]
        order = (0, 1) if scenario % 2 == 0 else (1, 0)
        target = (0, 0, 1, 1, 0, 0)[scenario]
        history, refs, sources = [], [None, None], [None, None]
        for session, k in enumerate((1, 0) if scenario in (0, 3, 4) else (0, 1)):
            role = ("user", "assistant")[scenario % 2] if k == target else ("assistant", "user")[scenario % 2]
            frame, value = facts[k][3:5]
            turns = [
                {"role": "user", "content": f"Record the notes for {entity}."},
                {"role": "assistant", "content": "The notes are ready."},
                {"role": role, "content": frame.format(e=neighbor, v=value, y=2023)},
            ]
            # Only one qualifier changes in the target passage. Its value
            # belongs to a different entity or year in the missing condition.
            e = neighbor if missing and k == target and scenario % 2 == 0 else entity
            y = 2023 if missing and k == target and scenario % 2 else 2024
            source = frame.format(e=e, v=value, y=y)
            turns.append({"role": role, "content": source})
            refs[k] = {"session": session, "turn": len(turns) - 1}
            sources[k] = source
            turns.append({"role": "assistant", "content": "That entry is recorded."})
            history.append({"capturedAt": f"2026-11-{10 + session:02d}T09:00:00Z", "turns": turns})
        a, b = (facts[k] for k in order)
        def phrase(fact, part):
            return fact[part].format(e=entity)
        question = {
            "direct": f"{phrase(a, 0)} {phrase(b, 0)}",
            "coordinated": f"Please provide {phrase(a, 1)} and {phrase(b, 1)}.",
            "indirect": f"Can you determine {phrase(a, 2)} as well as {phrase(b, 2)}?",
            "compact": f"For {entity}, report {phrase(a, 1)}; report {phrase(b, 1)}.",
        }[style]
        ident = f"scope-{seed}-{index:04d}"
        bank.append(dict(id=ident, category="multi_claim_planning", question=question, history=history,
                         expected=None if missing else " ".join(sources[k] for k in order),
                         required=[refs[k] for k in order]))
        labels.append(dict(id=ident, scenario=scenario, style=style,
                           answerability="missing" if missing else "answerable", fact_order=list(order),
                           claims=[dict(value=None if missing and k == target else facts[k][4], **refs[k])
                                   for k in order]))
    return bank, labels


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--seed", type=int, default=27411)
    parser.add_argument("--labels", type=Path, required=True)
    args = parser.parse_args()
    bank, labels = generate(args.seed)
    args.labels.write_text(json.dumps(labels, ensure_ascii=False) + "\n", encoding="utf-8")
    sys.stdout.buffer.write((json.dumps(bank, ensure_ascii=False) + "\n").encode("utf-8"))


if __name__ == "__main__":
    main()
