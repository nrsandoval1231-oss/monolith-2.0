"""Controlled paired questions about actions with corroboration and competing evidence."""
import argparse
import json
from pathlib import Path
import random
import sys

# Object, question, first and second facts, values, same-value account,
# different-value account, unrelated account, denial, unresolved account.
ROWS = (
    ("Pine shipment", "Who packed the Pine shipment? Where did the Pine shipment go?",
     "Ada packed the Pine shipment.", "The Pine shipment went to the east depot.",
     "Ada", "east depot", "A second manifest also lists the east depot.",
     "The dispatcher's log lists the west depot instead.",
     "The Elm shipment went to the west depot.",
     "The dispatcher withdrew that destination as incorrect.",
     "The logs list the east depot and west depot, and nobody knows which is correct."),
    ("River lecture", "Who delivered the River lecture? What did the River lecture cover?",
     "Ben delivered the River lecture.", "The River lecture covered bridge design.",
     "Ben", "bridge design", "The syllabus independently names bridge design.",
     "The audience notes name canal design instead.",
     "The Hill lecture covered canal design.",
     "The organizer confirmed that this description was false.",
     "One account says bridge design and another says canal design. The topic remains unknown."),
    ("Copper parcel", "Who sealed the Copper parcel? Where did the Copper parcel arrive?",
     "Nora sealed the Copper parcel.", "The Copper parcel arrived at the north station.",
     "Nora", "north station", "The receipt also identifies the north station.",
     "A courier's record identifies the south station.",
     "The Tin parcel arrived at the south station.",
     "The courier explicitly retracted that arrival location.",
     "Receipts disagree between the north station and south station. The arrival location is unknown."),
    ("Willow lesson", "Who taught the Willow lesson? What did the Willow lesson explain?",
     "Ivan taught the Willow lesson.", "The Willow lesson explained seed sorting.",
     "Ivan", "seed sorting", "The lesson plan likewise lists seed sorting.",
     "The classroom journal lists soil testing instead.",
     "The Reed lesson explained soil testing.",
     "The teacher said that topic claim was wrong.",
     "The plan says seed sorting but the journal says soil testing. Nobody can determine the topic."),
    ("Maple delivery", "Who arranged the Maple delivery? Where did the Maple delivery stop?",
     "Eli arranged the Maple delivery.", "The Maple delivery stopped at the orchard gate.",
     "Eli", "orchard gate", "A separate route sheet also names the orchard gate.",
     "The driver's notebook names the mill gate instead.",
     "The Birch delivery stopped at the mill gate.",
     "The driver later marked that stop as incorrect.",
     "The route sheets name both the orchard gate and mill gate. The actual stop is unknown."),
    ("Silver talk", "Who presented the Silver talk? What did the Silver talk describe?",
     "Zara presented the Silver talk.", "The Silver talk described kiln repairs.",
     "Zara", "kiln repairs", "The program independently mentions kiln repairs.",
     "The review mentions furnace repairs instead.",
     "The Bronze talk described furnace repairs.",
     "The editor confirmed that the description had been mistaken.",
     "The program says kiln repairs and the review says furnace repairs. The subject is still unknown."),
    ("Lake tour", "Who led the Lake tour? Where did the Lake tour finish?",
     "Hugo led the Lake tour.", "The Lake tour finished at the boathouse.",
     "Hugo", "boathouse", "The guide's map also marks the boathouse.",
     "The visitor's diary marks the pavilion instead.",
     "The Bay tour finished at the pavilion.",
     "The guide explicitly withdrew that finish location.",
     "The map and diary name the boathouse and pavilion. It is unknown which was the finish."),
    ("Cedar briefing", "Who opened the Cedar briefing? What did the Cedar briefing discuss?",
     "Lena opened the Cedar briefing.", "The Cedar briefing discussed road closures.",
     "Lena", "road closures", "The agenda also lists road closures.",
     "The minutes list rail closures instead.",
     "The Ash briefing discussed rail closures.",
     "The chair stated that this topic claim was incorrect.",
     "The agenda says road closures and the minutes say rail closures. The topic is unresolved."),
)
CONDITIONS = ("direct", "equal", "unrelated", "alternate", "denial", "unresolved")


def generate(seed):
    cells = [(i, c) for i in range(len(ROWS)) for c in CONDITIONS]
    random.Random(seed).shuffle(cells)
    bank, labels = [], []
    for index, (i, condition) in enumerate(cells):
        subject, question, a, b, v1, v2, equal, alternate, unrelated, denial, unresolved = ROWS[i]
        challenge = dict(direct="", equal=equal, unrelated=unrelated,
                         alternate=alternate, denial=denial, unresolved=unresolved)[condition]
        second = b + (" " + challenge if challenge else "")
        facts = [a, second]
        answerable = condition in ("direct", "equal", "unrelated")
        turns = [dict(role="user", content="Keep the register."),
                 dict(role="assistant", content="The register is open."),
                 dict(role="user", content="The notebook has a plain cover.")]
        refs = {}
        for k in ((0, 1) if i % 2 == 0 else (1, 0)):
            refs[k] = dict(session=0, turn=len(turns))
            turns.extend([dict(role="user", content=facts[k]),
                          dict(role="assistant", content="Recorded.")])
        ident = f"evidence-pair-{seed}-{index:04d}"
        bank.append(dict(id=ident, category="multi_claim_planning", question=question,
                         history=[dict(capturedAt="2026-12-12T09:00:00Z", turns=turns)],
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
    parser.add_argument("--seed", type=int, default=82703)
    parser.add_argument("--labels", type=Path, required=True)
    args = parser.parse_args()
    bank, labels = generate(args.seed)
    args.labels.write_text(json.dumps(labels, ensure_ascii=False) + chr(10), encoding="utf-8")
    sys.stdout.buffer.write((json.dumps(bank, ensure_ascii=False) + chr(10)).encode("utf-8"))


if __name__ == "__main__":
    main()
