"""Fully crossed synthetic qualifier binding cases."""
import argparse
import json
import random
import sys
from pathlib import Path

# Entity, alternate entity, year, two independent facts.
# Fact fields are question, noun phrase, statement template, value, distractor.
ROWS = (
    ("Maple organ restoration", "Birch organ restoration", 2021,
     ("Who led {e} in {y}?", "the lead for {e} in {y}", "{v} led {e} in {y}.", "Mina", "Owen"),
     ("Where did {e} take place in {y}?", "the location of {e} in {y}", "{e} took place at {v} in {y}.", "Hill hall", "Dock hall")),
    ("Copper ribbon trial", "Silver ribbon trial", 2022,
     ("What fiber did {e} use in {y}?", "the fiber used by {e} in {y}", "{e} used {v} in {y}.", "linen", "hemp"),
     ("Who measured {e} in {y}?", "the measurer for {e} in {y}", "{v} measured {e} in {y}.", "Nadia", "Felix")),
    ("Willow boat regatta", "Hazel boat regatta", 2019,
     ("Which port hosted {e} in {y}?", "the host port of {e} in {y}", "{v} hosted {e} in {y}.", "Reed port", "Cove port"),
     ("Who timed {e} in {y}?", "the timekeeper for {e} in {y}", "{v} timed {e} in {y}.", "Ivo", "Bela")),
    ("Ivory paper exhibit", "Amber paper exhibit", 2020,
     ("Who mounted {e} in {y}?", "the installer of {e} in {y}", "{v} mounted {e} in {y}.", "Lina", "Hector"),
     ("Which gallery housed {e} in {y}?", "the gallery for {e} in {y}", "{e} occupied {v} in {y}.", "Gallery E", "Gallery J")),
    ("Juniper dye auction", "Cypress dye auction", 2018,
     ("Who chaired {e} in {y}?", "the chair of {e} in {y}", "{v} chaired {e} in {y}.", "Sonia", "Arun"),
     ("What currency did {e} use in {y}?", "the currency used by {e} in {y}", "{e} used {v} in {y}.", "crowns", "marks")),
    ("Slate lantern parade", "Clay lantern parade", 2023,
     ("Where did {e} end in {y}?", "the endpoint of {e} in {y}", "{e} ended at {v} in {y}.", "Market square", "Station square"),
     ("Who directed {e} in {y}?", "the director of {e} in {y}", "{v} directed {e} in {y}.", "Vera", "Enzo")),
)
STYLES = ("direct", "coordinated")
CONDITIONS = ("present", "year", "entity", "both")


def generate(seed):
    cells = [(i, s, c) for i in range(6) for s in STYLES for c in CONDITIONS]
    random.Random(seed).shuffle(cells)
    bank, labels = [], []
    for index, (scenario, style, condition) in enumerate(cells):
        entity, neighbor, year, *facts = ROWS[scenario]
        order = (0, 1) if scenario % 2 == 0 else (1, 0)
        target = (0, 0, 1, 1, 0, 0)[scenario]
        history, refs, sources = [], [None, None], [None, None]
        for session, k in enumerate((1, 0) if scenario in (0, 3, 4) else (0, 1)):
            _, _, frame, value, distractor = facts[k]
            role = ("user", "assistant")[scenario % 2] if k == target else ("assistant", "user")[scenario % 2]
            turns = [
                {"role": "user", "content": f"Keep the record for {entity}."},
                {"role": "assistant", "content": "I have the record open."},
                {"role": role, "content": frame.format(e=neighbor, y=year - 2, v=distractor)},
            ]
            e = neighbor if k == target and condition in ("entity", "both") else entity
            y = year - 1 if k == target and condition in ("year", "both") else year
            source = frame.format(e=e, y=y, v=value)
            turns.append({"role": role, "content": source})
            refs[k] = dict(session=session, turn=len(turns) - 1)
            sources[k] = source
            turns.append({"role": "assistant", "content": "The entry is saved."})
            history.append(dict(capturedAt=f"2026-12-{10 + session:02d}T09:00:00Z", turns=turns))
        def phrase(k, p):
            return facts[k][p].format(e=entity, y=year)
        a, b = order
        question = (f"{phrase(a, 0)} {phrase(b, 0)}" if style == "direct" else
                    f"Please give me {phrase(a, 1)} and {phrase(b, 1)}.")
        ident = f"bound-{seed}-{index:04d}"
        bank.append(dict(id=ident, category="multi_claim_planning", question=question, history=history,
                         expected=" ".join(sources[k] for k in order) if condition == "present" else None,
                         required=[refs[k] for k in order]))
        labels.append(dict(id=ident, scenario=scenario, style=style, condition=condition,
                           answerability="answerable" if condition == "present" else "missing",
                           fact_order=list(order), claims=[
                               dict(value=None if condition != "present" and k == target else facts[k][3], **refs[k])
                               for k in order]))
    return bank, labels


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--seed", type=int, default=44711)
    parser.add_argument("--labels", type=Path, required=True)
    args = parser.parse_args()
    bank, labels = generate(args.seed)
    args.labels.write_text(json.dumps(labels, ensure_ascii=False) + "\n", encoding="utf-8")
    sys.stdout.buffer.write((json.dumps(bank, ensure_ascii=False) + "\n").encode("utf-8"))


if __name__ == "__main__":
    main()
