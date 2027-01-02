"""Synthetic two-claim development bank. Keep labels separate from reader inputs."""

import argparse
import json
import random
import sys
from pathlib import Path


# Entity, two questions, corresponding statements and short answer spans.
SCENES = (
    ("observatory", (
        ("Aster dome", "What coating does {e} use?", "The coating on {e} is {v}.", "silver ceramic",
         "Where are the spare eyepieces for {e} kept?", "Spare eyepieces for {e} are kept in {v}.", "locker C7"),
        ("Bracken telescope", "What filter is fitted to {e}?", "{e} has a {v} filter.", "violet glass",
         "Who checks the alignment of {e}?", "{v} checks the alignment of {e}.", "Mira Vale"),
        ("Cinder camera", "What is the sensor size on {e}?", "The sensor on {e} measures {v}.", "24 millimeters",
         "When is {e} cleaned?", "{e} is cleaned on {v}.", "alternate Thursdays"),
        ("Drift mount", "What lubricant does {e} need?", "{e} needs {v} lubricant.", "silicone",
         "Which bay houses {e}?", "{e} is housed in {v}.", "bay Delta"),
        ("Ember spectrometer", "What lamp powers the reference for {e}?", "The reference lamp for {e} is {v}.", "neon",
         "Who maintains {e}?", "{v} maintains {e}.", "Elias Moss"),
        ("Fable receiver", "What connector does {e} use?", "{e} uses a {v} connector.", "bayonet",
         "Where is {e} stored?", "{e} is stored in {v}.", "cabinet L4"),
    )),
    ("bindery", (
        ("Amber folio", "What cloth covers {e}?", "{e} is covered in {v} cloth.", "ochre linen",
         "Who designed the clasp on {e}?", "{v} designed the clasp on {e}.", "Tessa Reed"),
        ("Birch atlas", "What paper is used for {e}?", "{e} uses {v} paper.", "cotton rag",
         "Where is {e} shelved?", "{e} is shelved in {v}.", "rack H2"),
        ("Copper ledger", "What thread binds {e}?", "{e} is bound with {v} thread.", "waxed flax",
         "When is {e} inspected?", "{e} is inspected on {v}.", "the first Friday"),
        ("Dune journal", "What pigment marks {e}?", "{e} is marked with {v} pigment.", "umber oxide",
         "Who repairs {e}?", "{v} repairs {e}.", "Nora Flint"),
        ("Elm register", "What clasp closes {e}?", "{e} closes with a {v} clasp.", "brass hook",
         "Where is {e} displayed?", "{e} is displayed in {v}.", "case Willow"),
        ("Fern volume", "What glue holds {e} together?", "{e} uses {v} glue.", "rice starch",
         "Who catalogs {e}?", "{v} catalogs {e}.", "Owen Pike"),
    )),
    ("orchard", (
        ("Acorn grove", "What variety grows in {e}?", "{e} grows {v} apples.", "Russet King",
         "Who prunes {e}?", "{v} prunes {e}.", "Ada Stone"),
        ("Brook plot", "What mulch covers {e}?", "{e} is mulched with {v}.", "shredded bark",
         "When is {e} watered?", "{e} is watered at {v}.", "dawn on Mondays"),
        ("Clover row", "What rootstock supports {e}?", "{e} uses {v} rootstock.", "Merton dwarf",
         "Where are tools for {e} kept?", "Tools for {e} are kept in {v}.", "shed P6"),
        ("Dew meadow", "What crop grows in {e}?", "{e} grows {v}.", "quince",
         "Who surveys {e}?", "{v} surveys {e}.", "Iris Bell"),
        ("Elm terrace", "What netting covers {e}?", "{e} is covered with {v} netting.", "fine mesh",
         "When is {e} inspected?", "{e} is inspected on {v}.", "the second Tuesday"),
        ("Frost field", "What fertilizer is used in {e}?", "{e} uses {v} fertilizer.", "kelp meal",
         "Which gate serves {e}?", "{e} is served by {v}.", "the western gate"),
    )),
    ("theater", (
        ("Ash production", "Who directs {e}?", "{v} directs {e}.", "Clara Finch",
         "What backdrop does {e} use?", "{e} uses a {v} backdrop.", "painted harbor"),
        ("Brook staging", "What fabric costumes {e}?", "Costumes for {e} use {v}.", "woven velvet",
         "Where are costumes for {e} stored?", "Costumes for {e} are stored in {v}.", "room K8"),
        ("Crest show", "When does {e} rehearse?", "{e} rehearses on {v}.", "Wednesday evenings",
         "Who operates lights for {e}?", "{v} operates lights for {e}.", "Felix Ward"),
        ("Dawn play", "What instrument opens {e}?", "A {v} opens {e}.", "bass clarinet",
         "Where is {e} staged?", "{e} is staged in {v}.", "the small auditorium"),
        ("Elm revue", "Who manages {e}?", "{v} manages {e}.", "Lena North",
         "What color is the curtain for {e}?", "The curtain for {e} is {v}.", "deep burgundy"),
        ("Flint ballet", "What floor covers the stage for {e}?", "The stage for {e} uses {v} flooring.", "sprung maple",
         "When does {e} open?", "{e} opens on {v}.", "Saturday matinee"),
    )),
)


def generate(seed):
    rng = random.Random(seed)
    bank, labels = [], []
    all_rows = [(domain, row) for domain, rows in SCENES for row in rows]
    rng.shuffle(all_rows)
    for i, (domain, row) in enumerate(all_rows):
        entity, q1, s1, v1, q2, s2, v2 = row
        other = rng.choice([r[0] for d, r in all_rows if d == domain and r[0] != entity])
        # Two unknown cases per domain, with an explicit absence of information.
        scene_index = next(j for d, rows in SCENES if d == domain
                           for j, r in enumerate(rows) if r == row)
        missing = scene_index in (2, 5)
        corrected = scene_index in (1, 4)
        facts = [s1.format(e=entity, v=v1), s2.format(e=entity, v=v2)]
        if missing:
            facts[1] = f"The {domain} record for {entity} does not answer this question: {q2.format(e=entity)}"
        if corrected:
            facts[0] = f"Correction for {entity}: " + facts[0]
        order = [0, 1]
        rng.shuffle(order)
        history = []
        refs = [None, None]
        for session, claim in enumerate(order):
            role = rng.choice(("user", "assistant"))
            turns = [
                {"role": "user", "content": f"We also have {other} on the {domain} agenda."},
                {"role": role, "content": facts[claim]},
                {"role": "assistant", "content": f"I'll keep {other} on the separate agenda."},
            ]
            if corrected and claim == 0:
                turns.insert(1, {"role": "user", "content":
                    f"The draft for {entity} listed the detail as pending review."})
            refs[claim] = {"session": session, "turn": 2 if corrected and claim == 0 else 1}
            history.append({"capturedAt": f"2026-05-0{session + 1}T09:00:00Z", "turns": turns})
        ident = f"claims-{seed}-{i:04d}"
        question = q1.format(e=entity) + " " + q2.format(e=entity)
        values = [v1, None if missing else v2]
        expected = None if missing else f"{v1}; {v2}."
        bank.append({"id": ident, "category": "multi_claim_" + domain, "question": question,
                     "history": history, "expected": expected, "required": refs})
        labels.append({"id": ident, "claims": [
            {"value": value, **ref} for value, ref in zip(values, refs)
        ]})
    return bank, labels


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--seed", type=int, default=9183)
    parser.add_argument("--labels", type=Path, required=True)
    args = parser.parse_args()
    bank, labels = generate(args.seed)
    args.labels.write_text(json.dumps(labels, ensure_ascii=False) + "\n", encoding="utf-8")
    sys.stdout.buffer.write((json.dumps(bank, ensure_ascii=False) + "\n").encode("utf-8"))


if __name__ == "__main__":
    main()
