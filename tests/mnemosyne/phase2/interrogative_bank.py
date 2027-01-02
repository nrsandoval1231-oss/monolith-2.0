"""Matched introductions for explicit dated questions about open relations."""
import argparse
import json
from pathlib import Path
import random
import sys

# Event, neighbor, chair, first date, second date, second question and fact.
ROWS = (
    ("Cedar canal survey", "Alder canal survey", "Neri", "May 11, 2021", "June 17, 2021",
     "How many locks did the {e} inspect on {d}?", "The {e} inspected {v} locks on {d}.", "forty", "sixty"),
    ("Quartz tile auction", "Flint tile auction", "Mira", "March 8, 2022", "April 19, 2022",
     "How many lots did the {e} offer on {d}?", "The {e} offered {v} lots on {d}.", "eighteen", "twelve"),
    ("Willow seed census", "Birch seed census", "Iona", "July 4, 2020", "August 16, 2020",
     "How many samples did the {e} gather on {d}?", "The {e} gathered {v} samples on {d}.", "thirty", "twenty"),
    ("Copper ferry review", "Tin ferry review", "Felix", "February 9, 2023", "March 21, 2023",
     "How many crossings did the {e} record on {d}?", "The {e} recorded {v} crossings on {d}.", "seven", "nine"),
    ("Amber map workshop", "Pearl map workshop", "Dara", "January 12, 2021", "February 18, 2021",
     "Whom did Mira brief about the {e} on {d}?", "Mira briefed {v} about the {e} on {d}.", "Nadia", "Vera"),
    ("Sable kiln inspection", "Slate kiln inspection", "Orin", "April 6, 2022", "May 24, 2022",
     "Whom did Tessa advise about the {e} on {d}?", "Tessa advised {v} about the {e} on {d}.", "Lina", "Keon"),
    ("Velvet stage review", "Velour stage review", "Esme", "September 3, 2019", "October 15, 2019",
     "Whom did Ravi interview about the {e} on {d}?", "Ravi interviewed {v} about the {e} on {d}.", "Pia", "Arden"),
    ("Nickel pump audit", "Zinc pump audit", "Luca", "November 7, 2024", "December 20, 2024",
     "Whom did Niko consult about the {e} on {d}?", "Niko consulted {v} about the {e} on {d}.", "Omar", "Soren"),
)
CONDITIONS = ("direct", "missing_or_reversed", "named_date_distraction")
STYLES = ("plain", "intro")
INTRODUCTIONS = (
    "Here are the two questions.", "Please consider both questions.",
    "I have a couple of questions.", "The following questions come to mind.",
    "Please address the following.", "I have two things to ask.",
    "Here is what I would like to know.", "Please answer both questions.",
)


def generate(seed):
    cells = [(i, c, s) for i in range(len(ROWS)) for c in CONDITIONS for s in STYLES]
    random.Random(seed).shuffle(cells)
    bank, labels = [], []
    for index, (scenario, condition, style) in enumerate(cells):
        event, neighbor, chair, d1, d2, question2, frame, value, alternate = ROWS[scenario]
        question1 = f"Who chaired the {event} on {d1}?"
        question = question1 + " " + question2.format(e=event, d=d2)
        if style == "intro":
            question = INTRODUCTIONS[scenario] + " " + question
        texts = [f"{chair} chaired the {event} on {d1}.", frame.format(e=event, d=d2, v=value)]
        if condition == "missing_or_reversed":
            if scenario < 4:
                texts[1] = f"The venue for the {event} on {d2} was published."
            else:
                actor = ("Mira", "Tessa", "Ravi", "Niko")[scenario - 4]
                # Reversing the grammatical roles does not answer the question.
                verb = ("briefed", "advised", "interviewed", "consulted")[scenario - 4]
                texts[1] = f"{alternate} {verb} {actor} about the {event} on {d2}."
        order = (0, 1)  # Question 1 always asks for the chair.
        source_order = (0, 1) if scenario % 2 == 0 else (1, 0)
        if scenario % 3 == 0:
            source_order = source_order[::-1]
        history, refs = [], {}
        for session, k in enumerate(source_order):
            turns = [dict(role="user", content="Keep the event record."),
                     dict(role="assistant", content="The record is open."),
                     dict(role=("user", "assistant")[(scenario + k) % 2], content=texts[k]),
                     dict(role="assistant", content="The record is saved.")]
            history.append(dict(capturedAt=f"2026-12-{12 + session:02d}T09:00:00Z", turns=turns))
            refs[k] = dict(session=session, turn=2)
        if condition == "named_date_distraction":
            for session, text in enumerate((
                frame.format(e=neighbor, d=d2, v=alternate),
                frame.format(e=event, d="January 2, 2016", v=alternate),
            )):
                history.append(dict(capturedAt=f"2026-12-{14 + session:02d}T09:00:00Z", turns=[
                    dict(role="user", content="Keep the additional record."),
                    dict(role="assistant", content="The record is open."),
                    dict(role="user", content=text),
                    dict(role="assistant", content="The record is saved.")]))
        ident = f"interrogative-{seed}-{index:04d}"
        answerable = condition != "missing_or_reversed"
        bank.append(dict(id=ident, category="multi_claim_planning", question=question, history=history,
                         expected=" ".join(texts[k] for k in order) if answerable else None,
                         required=[refs[k] for k in order]))
        labels.append(dict(id=ident, scenario=scenario, condition=condition, style=style,
                           pair_id=f"{scenario}-{condition}",
                           answerability="answerable" if answerable else "missing",
                           fact_order=list(order), claims=[
                               dict(value=None if k == 1 and not answerable else (chair, value)[k], **refs[k])
                               for k in order]))
    return bank, labels


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--seed", type=int, default=76217)
    parser.add_argument("--labels", type=Path, required=True)
    args = parser.parse_args()
    bank, labels = generate(args.seed)
    args.labels.write_text(json.dumps(labels, ensure_ascii=False) + chr(10), encoding="utf-8")
    sys.stdout.buffer.write((json.dumps(bank, ensure_ascii=False) + chr(10)).encode("utf-8"))


if __name__ == "__main__":
    main()
