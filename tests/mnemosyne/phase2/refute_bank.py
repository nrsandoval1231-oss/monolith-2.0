"""Synthetic paired verb questions testing corroboration and retraction."""
import argparse
import json
from pathlib import Path
import random
import sys

# Object, questions, stable fact/value, contested fact/value, alternative,
# implicit reference, unrelated record.
ROWS = (
    ("Bracken lantern", "Who assembled the Bracken lantern?", "What color is the Bracken lantern?",
     "Iris assembled the Bracken lantern.", "Iris", "The Bracken lantern is amber.", "amber", "violet",
     "Its color is violet.", "The Sedge lantern is violet."),
    ("Plover crate", "Who packed the Plover crate?", "Where was the Plover crate sent?",
     "Dara packed the Plover crate.", "Dara", "The Plover crate went to Dock Seven.", "Dock Seven", "Dock Two",
     "It went to Dock Two.", "The Finch crate went to Dock Two."),
    ("Saffron clock", "Who calibrated the Saffron clock?", "What is the Saffron clock's setting?",
     "Owen calibrated the Saffron clock.", "Owen", "The Saffron clock is set to noon.", "noon", "midnight",
     "It is set to midnight.", "The Ochre clock is set to midnight."),
    ("Kestrel banner", "Who stitched the Kestrel banner?", "Where was the Kestrel banner hung?",
     "Leena stitched the Kestrel banner.", "Leena", "The Kestrel banner hangs in Hall A.", "Hall A", "Hall C",
     "It hangs in Hall C.", "The Osprey banner hangs in Hall C."),
    ("Juniper spool", "Who wound the Juniper spool?", "What thread is on the Juniper spool?",
     "Amir wound the Juniper spool.", "Amir", "The Juniper spool holds linen thread.", "linen thread", "silk thread",
     "It holds silk thread.", "The Laurel spool holds silk thread."),
    ("Pebble bowl", "Who glazed the Pebble bowl?", "What finish does the Pebble bowl have?",
     "Nell glazed the Pebble bowl.", "Nell", "The Pebble bowl has a matte finish.", "matte finish", "gloss finish",
     "It has a gloss finish.", "The Flint bowl has a gloss finish."),
    ("Marsh compass", "Who repaired the Marsh compass?", "Where is the Marsh compass kept?",
     "Theo repaired the Marsh compass.", "Theo", "The Marsh compass is kept in Locker B.", "Locker B", "Locker D",
     "It is kept in Locker D.", "The Fen compass is kept in Locker D."),
    ("Cobalt kite", "Who framed the Cobalt kite?", "What shape is the Cobalt kite?",
     "Ada framed the Cobalt kite.", "Ada", "The Cobalt kite is hexagonal.", "hexagonal", "diamond-shaped",
     "It is diamond-shaped.", "The Azure kite is diamond-shaped."),
)
CONDITIONS = ("direct", "corroborated", "unrelated", "conflicting", "denied", "unresolved")


def generate(seed):
    cells = [(i, c) for i in range(len(ROWS)) for c in CONDITIONS]
    random.Random(seed).shuffle(cells)
    bank, labels = [], []
    for index, (i, condition) in enumerate(cells):
        subject, q1, q2, stable, v1, fact, v2, alt, implicit, noise = ROWS[i]
        turns = [dict(role="user", content="Keep these workshop notes."),
                 dict(role="assistant", content="Recorded.")]
        history = [dict(capturedAt="2026-12-14T09:00:00Z", turns=turns)]
        def add(content, new_session=False):
            nonlocal turns
            if new_session:
                turns = []
                history.append(dict(capturedAt="2026-12-15T09:00:00Z", turns=turns))
            ref = dict(session=len(history) - 1, turn=len(turns))
            turns.extend([dict(role="user", content=content),
                          dict(role="assistant", content="Recorded.")])
            return ref
        add("The workshop register was checked after lunch.")
        if condition == "unrelated":
            add(noise)
        # Alternate within-turn and separate-turn source arrangements.
        if i % 2 == 0 and condition == "direct":
            refs = [add(stable + " " + fact)]
            refs = [refs[0], refs[0].copy()]
        else:
            first = add(stable)
            second = add(fact, new_session=bool(i % 2))
            refs = [first, second]
        if condition == "corroborated":
            add(f"Another workshop record confirms: {fact}")
        elif condition == "conflicting":
            add(implicit)
        elif condition == "denied":
            add(f"The report of {v2} for the {subject} was mistaken. That detail was never true.")
        elif condition == "unresolved":
            add(f"The records disagree about the {subject}. The possibilities are {v2} or {alt}; "
                "nobody has confirmed which is correct.")
        answerable = condition in ("direct", "corroborated", "unrelated")
        question = q1 + " " + q2
        ident = f"refute-pair-{seed}-{index:04d}"
        bank.append(dict(id=ident, category="multi_claim_planning", question=question,
                         history=history,
                         expected=stable + " " + fact if answerable else None,
                         required=list({(r["session"], r["turn"]): r for r in refs}.values())))
        labels.append(dict(id=ident, scenario=i, condition=condition,
                           answerability="answerable" if answerable else "missing",
                           fact_order=[0, 1],
                           claims=[dict(value=v1, **refs[0]),
                                   dict(value=v2 if answerable else None, **refs[1])]))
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
