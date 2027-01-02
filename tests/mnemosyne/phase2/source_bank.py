"""Synthetic source-turn pairs for studying evidence selection."""
import argparse
import json
from pathlib import Path
import random
import sys

# Subject, person question, detail question, person fact, detail fact,
# person, detail, corroboration, alternative, unrelated, denial, unresolved.
ROWS = (
    ("Quartz dispatch", "Who authorized the Quartz dispatch?", "Where was the Quartz dispatch routed?",
     "Mira authorized the Quartz dispatch.", "The Quartz dispatch was routed to the elm terminal.",
     "Mira", "elm terminal", "The routing receipt also names the elm terminal.",
     "The carrier instead names the ash terminal.", "The Slate dispatch was routed to the ash terminal.",
     "The carrier says that routing was incorrect.", "The receipt names the elm terminal and the carrier names the ash terminal. The route is unknown."),
    ("Dahlia seminar", "Who hosted the Dahlia seminar?", "What did the Dahlia seminar examine?",
     "Owen hosted the Dahlia seminar.", "The Dahlia seminar examined tidal mapping.",
     "Owen", "tidal mapping", "The program independently lists tidal mapping.",
     "The reviewer lists coastal erosion instead.", "The Iris seminar examined coastal erosion.",
     "The host says that topic was wrongly recorded.", "The program lists tidal mapping and the review lists coastal erosion. The topic is unknown."),
    ("Amber crate", "Who inspected the Amber crate?", "Where was the Amber crate stored?",
     "Priya inspected the Amber crate.", "The Amber crate was stored in the birch shed.",
     "Priya", "birch shed", "The inventory also records the birch shed.",
     "The guard records the cedar shed instead.", "The Jade crate was stored in the cedar shed.",
     "The guard says the storage claim is false.", "The inventory names the birch shed and the guard names the cedar shed. The location is unresolved."),
    ("Juniper workshop", "Who moderated the Juniper workshop?", "What did the Juniper workshop practice?",
     "Caleb moderated the Juniper workshop.", "The Juniper workshop practiced paper folding.",
     "Caleb", "paper folding", "The handout likewise names paper folding.",
     "The observer lists rope tying instead.", "The Spruce workshop practiced rope tying.",
     "The moderator confirms that practice topic was mistaken.", "The handout says paper folding and the observer says rope tying. The topic remains unknown."),
    ("Indigo courier run", "Who scheduled the Indigo courier run?", "Where did the Indigo courier run end?",
     "Tessa scheduled the Indigo courier run.", "The Indigo courier run ended at the quarry gate.",
     "Tessa", "quarry gate", "The route card also names the quarry gate.",
     "The courier names the orchard gate instead.", "The Ochre courier run ended at the orchard gate.",
     "The courier says that endpoint was incorrect.", "The card names the quarry gate and the courier names the orchard gate. The endpoint is unknown."),
    ("Flint lecture", "Who introduced the Flint lecture?", "What did the Flint lecture cover?",
     "Rafael introduced the Flint lecture.", "The Flint lecture covered ceramic glazing.",
     "Rafael", "ceramic glazing", "The syllabus also mentions ceramic glazing.",
     "The audience notes mention glass casting instead.", "The Chalk lecture covered glass casting.",
     "The lecturer says that description is incorrect.", "The syllabus says ceramic glazing and the notes say glass casting. The subject is unresolved."),
    ("Willow excursion", "Who guided the Willow excursion?", "Where did the Willow excursion stop?",
     "Nadia guided the Willow excursion.", "The Willow excursion stopped at the reed pavilion.",
     "Nadia", "reed pavilion", "The itinerary also marks the reed pavilion.",
     "The visitor log marks the stone pavilion instead.", "The Alder excursion stopped at the stone pavilion.",
     "The guide says that stop was recorded incorrectly.", "The itinerary marks the reed pavilion and the log marks the stone pavilion. The stop is unknown."),
    ("Cobalt briefing", "Who chaired the Cobalt briefing?", "What did the Cobalt briefing address?",
     "Felix chaired the Cobalt briefing.", "The Cobalt briefing addressed bridge upkeep.",
     "Felix", "bridge upkeep", "The agenda independently lists bridge upkeep.",
     "The minutes list tunnel upkeep instead.", "The Silver briefing addressed tunnel upkeep.",
     "The chair confirms that topic claim was wrong.", "The agenda lists bridge upkeep and the minutes list tunnel upkeep. The topic is unknown."),
)

CONDITIONS = ("direct", "equal", "unrelated", "alternate", "denial", "unresolved")


def generate(seed):
    cells = [(i, condition) for i in range(len(ROWS)) for condition in CONDITIONS]
    random.Random(seed).shuffle(cells)
    bank, labels = [], []
    for index, (i, condition) in enumerate(cells):
        subject, q1, q2, a, b, v1, v2, equal, alternate, unrelated, denial, unresolved = ROWS[i]
        challenge = dict(direct="", equal=equal, unrelated=unrelated,
                         alternate=alternate, denial=denial, unresolved=unresolved)[condition]
        # Keep the qualification in the same turn as the detail claim.
        facts = [a, b + (" " + challenge if challenge else "")]
        answerable = condition in ("direct", "equal", "unrelated")
        turns = [dict(role="user", content="Keep these minutes."),
                 dict(role="assistant", content="The minutes are open.")]
        refs = {}
        order = (0, 1) if i % 2 == 0 else (1, 0)
        for k in order:
            refs[k] = dict(session=0, turn=len(turns))
            role = "user" if k == 0 else "assistant"
            turns.append(dict(role=role, content=facts[k]))
            turns.append(dict(role="assistant" if role == "user" else "user",
                              content="That is noted."))
        ident = f"source-pair-{seed}-{index:04d}"
        bank.append(dict(id=ident, category="multi_claim_planning", question=q1 + " " + q2,
                         history=[dict(capturedAt="2026-12-15T10:00:00Z", turns=turns)],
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
    parser.add_argument("--seed", type=int, default=83419)
    parser.add_argument("--labels", type=Path, required=True)
    args = parser.parse_args()
    bank, labels = generate(args.seed)
    args.labels.write_text(json.dumps(labels, ensure_ascii=False) + chr(10), encoding="utf-8")
    sys.stdout.buffer.write((json.dumps(bank, ensure_ascii=False) + chr(10)).encode("utf-8"))


if __name__ == "__main__":
    main()
