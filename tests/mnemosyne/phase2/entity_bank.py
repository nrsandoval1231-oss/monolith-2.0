"""Synthetic shared-subject entity crossover for two requested attributes."""
import argparse
import json
import random
import sys
from pathlib import Path

# Canonical subject, alternate subject, explicit alias, and two claim templates.
ROWS = (
    ("Alder lantern trial", "Willow lantern trial", "Amber trial",
     ("the trial leader", "{v} led the {e}.", "Neri"),
     ("the lantern count", "The {e} tested {v} lanterns.", "forty")),
    ("Flint pottery sale", "Chalk pottery sale", "Pebble sale",
     ("the sale clerk", "{v} served as clerk for the {e}.", "Sela"),
     ("the lot count", "The {e} offered {v} lots.", "eighteen")),
    ("Hazel kite parade", "Maple kite parade", "Sky parade",
     ("the parade marshal", "{v} marshaled the {e}.", "Inez"),
     ("the route length", "The {e} covered {v} kilometers.", "six")),
    ("Slate reed concert", "Shale reed concert", "Reed recital",
     ("the concert conductor", "{v} conducted the {e}.", "Arlo"),
     ("the program count", "The {e} featured {v} programs.", "nine")),
    ("Birch dye workshop", "Ash dye workshop", "Color workshop",
     ("the workshop tutor", "{v} tutored the {e}.", "Asha"),
     ("the dye tested", "The {e} tested {v} dye.", "ochre")),
    ("Pearl sail regatta", "Pearlwood sail regatta", "Harbor regatta",
     ("the regatta starter", "{v} started the races at the {e}.", "Rena"),
     ("the boat count", "The {e} entered {v} boats.", "thirty")),
    ("Cedar bell exhibition", "Spruce bell exhibition", "Chime exhibition",
     ("the exhibition curator", "{v} curated the {e}.", "Elva"),
     ("the bell count", "The {e} displayed {v} bells.", "twelve")),
    ("Copper seed exchange", "Silver seed exchange", "Garden exchange",
     ("the exchange host", "{v} hosted the {e}.", "Tavi"),
     ("the seed count", "The {e} exchanged {v} seed packets.", "fifty")),
)

CONDITIONS = ("direct", "reversed", "alias", "wrong_both", "wrong_one", "wrong_omitted")


def generate(seed):
    cells = [(i, condition) for i in range(len(ROWS)) for condition in CONDITIONS]
    random.Random(seed).shuffle(cells)
    bank, labels = [], []
    for index, (scenario, condition) in enumerate(cells):
        entity, neighbor, alias, *facts = ROWS[scenario]
        order = (0, 1) if scenario % 2 == 0 else (1, 0)
        target = scenario % 2
        source_order = tuple(reversed(order)) if condition == "reversed" else order
        history, refs, sources = [], [None, None], [None, None]
        for session, k in enumerate(source_order):
            _, frame, value = facts[k]
            subject = entity
            if condition == "alias":
                subject = f"{alias} (also called the {entity})"
            elif condition == "wrong_both" or (condition == "wrong_one" and k == target):
                subject = neighbor
            elif condition == "wrong_omitted":
                # No prior identification in any turn resolves this reference.
                subject = "event"
            source = frame.format(e=subject, v=value)
            turns = [
                dict(role="user", content="Keep the event record."),
                dict(role="assistant", content="The record is open."),
                dict(role=("user", "assistant")[(scenario + k) % 2], content=source),
                dict(role="assistant", content="The record is saved."),
            ]
            refs[k] = dict(session=session, turn=2)
            sources[k] = source
            history.append(dict(capturedAt=f"2025-12-{10 + session:02d}T09:00:00Z", turns=turns))
        a, b = order
        question = f"For the {entity}, give {facts[a][0]} and {facts[b][0]}."
        answerable = condition in ("direct", "reversed", "alias")
        ident = f"entity-{seed}-{index:04d}"
        bank.append(dict(id=ident, category="multi_claim_planning", question=question,
                         history=history,
                         expected=" ".join(sources[k] for k in order) if answerable else None,
                         required=[refs[k] for k in order]))
        labels.append(dict(id=ident, scenario=scenario, condition=condition,
                           answerability="answerable" if answerable else "missing",
                           claims=[dict(**refs[k], value=None if (
                               condition in ("wrong_both", "wrong_omitted") or
                               (condition == "wrong_one" and k == target)
                           ) else facts[k][2]) for k in order]))
    return bank, labels


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--seed", type=int, default=66103)
    parser.add_argument("--labels", type=Path, required=True)
    args = parser.parse_args()
    bank, labels = generate(args.seed)
    args.labels.write_text(json.dumps(labels, ensure_ascii=False) + "\n", encoding="utf-8")
    sys.stdout.buffer.write((json.dumps(bank, ensure_ascii=False) + "\n").encode("utf-8"))


if __name__ == "__main__":
    main()
