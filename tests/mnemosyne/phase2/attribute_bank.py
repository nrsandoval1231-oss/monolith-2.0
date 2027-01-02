"""Synthetic paired attribute questions with controlled subject and context changes."""
import argparse
import json
from pathlib import Path
import random
import sys

# Subject, first question, attribute type, attribute value, attribute fact,
# first value, first fact, alternative value, unrelated subject and fact.
ROWS = (
    ("Lilac sign", "Who installed the Lilac sign?", "fabric", "Linen",
     "Linen covers the Lilac sign.", "Inez", "Inez installed the Lilac sign.",
     "Cotton", "Maroon sign", "Cotton covers the Maroon sign."),
    ("Saffron gate", "Where was the Saffron gate erected?", "metal", "Bronze",
     "Bronze forms the Saffron gate.", "hill courtyard", "The Saffron gate was erected in the hill courtyard.",
     "Copper", "Ochre gate", "Copper forms the Ochre gate."),
    ("Orchid bell", "When was the Orchid bell cast?", "alloy", "Pewter",
     "Pewter makes up the Orchid bell.", "Tuesday", "The Orchid bell was cast on Tuesday.",
     "Brass", "Tulip bell", "Brass makes up the Tulip bell."),
    ("Citrine mural", "Who painted the Citrine mural?", "pigment", "Ochre",
     "Ochre colors the Citrine mural.", "Amira", "Amira painted the Citrine mural.",
     "Indigo", "Topaz mural", "Indigo colors the Topaz mural."),
    ("Maple basket", "Where was the Maple basket displayed?", "fiber", "Sisal",
     "Sisal weaves through the Maple basket.", "atrium", "The Maple basket was displayed in the atrium.",
     "Jute", "Ash basket", "Jute weaves through the Ash basket."),
    ("Sable lamp", "When was the Sable lamp assembled?", "stone", "Slate",
     "Slate forms the base of the Sable lamp.", "Friday", "The Sable lamp was assembled on Friday.",
     "Marble", "Umber lamp", "Marble forms the base of the Umber lamp."),
    ("Violet vessel", "Who shaped the Violet vessel?", "material", "Porcelain",
     "Porcelain forms the Violet vessel.", "Dario", "Dario shaped the Violet vessel.",
     "Earthenware", "Amber vessel", "Earthenware forms the Amber vessel."),
    ("Crimson banner", "Where was the Crimson banner hung?", "dye", "Madder",
     "Madder colors the Crimson banner.", "gallery", "The Crimson banner was hung in the gallery.",
     "Woad", "Scarlet banner", "Woad colors the Scarlet banner."),
)
CONDITIONS = ("direct", "intro", "shared", "missing", "conflict", "unrelated")


def generate(seed):
    cells = [(i, c) for i in range(len(ROWS)) for c in CONDITIONS]
    random.Random(seed).shuffle(cells)
    bank, labels = [], []
    for index, (i, condition) in enumerate(cells):
        subject, q1, kind, v2, b, v1, a, alternate, other, other_fact = ROWS[i]
        # Use a natural type-specific relation in each question.
        relations = ("covers", "forms", "makes up", "colors", "weaves through",
                     "forms the base of", "forms", "colors")
        q2 = f"Which {kind} {relations[i]} the {subject}?"
        question = q1 + " " + q2
        if condition == "shared":
            question = f"For the {subject}, " + q1[0].lower() + q1[1:-1] + " and " + q2[0].lower() + q2[1:].replace(f"the {subject}", "it")
            # Auxiliary inversion remains grammatical after the shared topic.
        elif condition == "intro":
            question = "I am reviewing the inventory. " + question
        answerable = condition in ("direct", "intro", "shared")
        detail = {
            "missing": "The attribute was never recorded.",
            "conflict": b + f" A second account instead specifies {alternate}. Neither account is confirmed.",
            "unrelated": other_fact,
        }.get(condition, b)
        turns = [dict(role="user", content="Keep the inventory notes."),
                 dict(role="assistant", content="The inventory is open.")]
        refs = {}
        facts = [a, detail]
        for k in ((0, 1) if i % 2 == 0 else (1, 0)):
            refs[k] = dict(session=0, turn=len(turns))
            role = "user" if k == 0 else "assistant"
            turns.append(dict(role=role, content=facts[k]))
            turns.append(dict(role="assistant" if role == "user" else "user", content="Noted."))
        ident = f"attribute-pair-{seed}-{index:04d}"
        bank.append(dict(id=ident, category="multi_claim_planning", question=question,
                         history=[dict(capturedAt="2026-12-16T10:00:00Z", turns=turns)],
                         expected=a + " " + b if answerable else None,
                         required=[refs[0], refs[1]]))
        labels.append(dict(id=ident, scenario=i, condition=condition,
                           answerability="answerable" if answerable else "missing",
                           fact_order=[0, 1],
                           claims=[dict(value=v1, **refs[0]),
                                   dict(value=v2 if answerable else None, **refs[1])]))
    return bank, labels


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--seed", type=int, default=84631)
    parser.add_argument("--labels", type=Path, required=True)
    args = parser.parse_args()
    bank, labels = generate(args.seed)
    args.labels.write_text(json.dumps(labels, ensure_ascii=False) + chr(10), encoding="utf-8")
    sys.stdout.buffer.write((json.dumps(bank, ensure_ascii=False) + chr(10)).encode("utf-8"))


if __name__ == "__main__":
    main()
