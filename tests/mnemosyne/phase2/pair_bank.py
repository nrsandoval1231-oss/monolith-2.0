"""Paired object properties with controlled wording and evidence contrasts."""
import argparse
import json
from pathlib import Path
import random
import re
import sys

# Object, person, verb, property question, property statement, value,
# distractor object, person and value.
ROWS = (
    ("Saffron compass", "Ada", "made", "What is it made of?", "made of", "copper", "Indigo compass", "Mira", "brass"),
    ("Willow lantern", "Bram", "designed", "What powers it?", "powered by", "lamp oil", "Reed lantern", "Nora", "wax"),
    ("Cobalt spindle", "Cleo", "assembled", "What does it spin?", "used to spin", "linen", "Ochre spindle", "Oren", "wool"),
    ("Amber vessel", "Dara", "painted", "What does it hold?", "used to hold", "salt", "Jade vessel", "Pavel", "grain"),
    ("Silver tablet", "Eli", "engraved", "What does it depict?", "depicts", "a heron", "Ivory tablet", "Quinn", "a fox"),
    ("Coral whistle", "Faye", "carved", "What note does it sound?", "sounds", "a low C", "Pearl whistle", "Rafi", "a high D"),
    ("Ochre cradle", "Gio", "restored", "What supports it?", "supported by", "a brass frame", "Teal cradle", "Sana", "a wooden frame"),
    ("Olive prism", "Hana", "polished", "What light does it transmit?", "transmits", "green light", "Lilac prism", "Tari", "violet light"),
)
CONDITIONS = ("direct", "reversed", "shared", "missing", "conflicting", "denied")


def generate(seed):
    cells = [(i, c) for i in range(len(ROWS)) for c in CONDITIONS]
    random.Random(seed).shuffle(cells)
    bank, labels = [], []
    for index, (i, condition) in enumerate(cells):
        obj, maker, verb, what_it, prop, material, other, other_maker, other_material = ROWS[i]
        who = f"Who {verb} the {obj}?"
        what = re.sub(r"\bit\b", f"the {obj}", what_it)
        if condition == "shared":
            question = f"For the {obj}, who {verb} it and {what_it[0].lower() + what_it[1:]}"
        elif condition == "reversed":
            question = what + " " + who
        else:
            question = who + " " + what
        a = f"{maker} {verb} the {obj}."
        def property_sentence(name, value):
            if prop in ("made of", "powered by", "used to spin", "used to hold", "supported by"):
                return f"The {name} is {prop} {value}."
            return f"The {name} {prop} {value}."
        b = property_sentence(obj, material)
        distractor = f"{other_maker} {verb} the {other}. " + property_sentence(other, other_material)
        if condition == "missing":
            b = f"The requested property of the {obj} is unknown."
        elif condition == "conflicting":
            b += " Another inventory disagrees: " + property_sentence(obj, other_material)
        elif condition == "denied":
            b += f" That property claim about the {obj} was explicitly denied."
        statements = [a, b]
        # Vary evidence position independently of question order.
        order = (0, 1) if i % 2 == 0 else (1, 0)
        turns = [dict(role="user", content="Keep the inventory record."),
                 dict(role="assistant", content="The record is open."),
                 dict(role="user", content=distractor)]
        refs = {}
        for k in order:
            refs[k] = dict(session=0, turn=len(turns))
            turns.append(dict(role="user", content=statements[k]))
            turns.append(dict(role="assistant", content="Recorded."))
        fact_order = [1, 0] if condition == "reversed" else [0, 1]
        answerable = condition in ("direct", "reversed", "shared")
        ident = f"pair-contrast-{seed}-{index:04d}"
        bank.append(dict(id=ident, category="multi_claim_planning", question=question,
                         history=[dict(capturedAt="2026-12-12T09:00:00Z", turns=turns)],
                         expected=" ".join(statements[k] for k in fact_order) if answerable else None,
                         required=[refs[k] for k in fact_order]))
        labels.append(dict(id=ident, scenario=i, condition=condition,
                           answerability="answerable" if answerable else "missing",
                           fact_order=fact_order,
                           claims=[dict(value=maker, **refs[0]),
                                   dict(value=material if answerable else None, **refs[1])]))
    return bank, labels


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--seed", type=int, default=82703)
    parser.add_argument("--labels", type=Path, required=True)
    args = parser.parse_args()
    bank, labels = generate(args.seed)
    args.labels.write_text(json.dumps(labels, ensure_ascii=False) + chr(10), encoding="utf-8")
    sys.stdout.buffer.write((json.dumps(bank, ensure_ascii=False) + chr(10)).encode("utf-8"))


if __name__ == "__main__":
    main()
