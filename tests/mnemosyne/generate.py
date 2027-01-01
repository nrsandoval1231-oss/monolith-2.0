"""Exposed, reproducible synthetic development cases for Mnemosyne."""
import argparse
import json
import random
from datetime import date, timedelta


def _label(n):
    # Alphabetic identifiers keep the synthetic grammar unambiguous.
    out = ""
    while True:
        out = chr(97 + n % 26) + out
        n = n // 26 - 1
        if n < 0:
            return out


def cases(seed, count):
    if count < 0:
        raise ValueError("count must be nonnegative")
    rng = random.Random(seed)
    result = []
    categories = ("elapsed", "conditional", "supersession", "speaker",
                  "multihop", "conflicting", "insufficient", "distractor")
    for i in range(count):
        category = categories[i % len(categories)]
        task = "Project " + _label(i).title()
        other = task + " Archive"
        people = rng.sample(["Avery", "Blair", "Casey", "Devon", "Ellis", "Finley"], 6)
        speaker, second, person, alternate, manager, outsider = people
        hour = f"{rng.randrange(8, 19):02d}:00"
        day = date(2025, 1, 1) + timedelta(days=rng.randrange(365))
        notes = []
        paraphrase = rng.random() < 0.5

        def add(text, author=speaker, when=day):
            ident = "n" + str(len(notes))
            notes.append({"id": ident, "text": text, "date": when.isoformat(), "speaker": author})
            return ident

        def assignment(t, who, author=speaker, time=hour):
            if paraphrase:
                return f"At {time} UTC, {author} gave {t} to {who}."
            return f"At {time} UTC, {author} assigned {t} to {who}."

        answer, evidence = None, []
        if category == "elapsed":
            days = rng.randrange(1, 31)
            start = day - timedelta(days=days)
            start_verb = "began" if paraphrase else "started"
            a = add(f"At {start.isoformat()} UTC, {speaker} {start_verb} {task}.", when=start)
            b = add(f"At {day.isoformat()} UTC, {speaker} ended {task}.")
            add(f"At {day.isoformat()} UTC, {second} ended {other}.", second)
            question = (f"How long in days did {task} run?" if paraphrase else
                        f"How many days between {task} started and {task} ended?")
            answer, evidence = str(days), [a, b]
        elif category == "conditional":
            condition = rng.choice(["the gate opens", "the review passes", "the permit arrives"])
            conjunction = "Provided" if paraphrase else "If"
            a = add(f"{conjunction} {condition}, {task} is assigned to {person}.")
            add(f"If the backup arrives, {task} is assigned to {alternate}.")
            question = (f"Who gets {task} if {condition}?" if paraphrase else
                        f"Who was assigned {task} if {condition}?")
            answer, evidence = person, [a]
        elif category == "supersession":
            add(assignment(task, alternate))
            a = add("Correction: " + assignment(task, person), when=day + timedelta(days=1))
            question = f"Who was assigned {task} at {hour} UTC?"
            answer, evidence = person, [a]
        elif category == "speaker":
            add(assignment(task, alternate, second), second)
            a = add(assignment(task, person))
            question = f"Who did {speaker} assign {task} to at {hour} UTC?"
            answer, evidence = person, [a]
        elif category == "multihop":
            a = add(assignment(task, person))
            relation = "works under" if paraphrase else "reports to"
            b = add(f"{person} {relation} {manager}.")
            add(f"{alternate} reports to {outsider}.")
            question = (f"Who is the manager of the person assigned {task} at {hour} UTC?" if paraphrase else
                        f"Who manages the person assigned {task} at {hour} UTC?")
            answer, evidence = manager, [a, b]
        elif category == "conflicting":
            add(assignment(task, person))
            add(assignment(task, alternate, second), second)
            question = (f"Who received {task} at {hour} UTC?" if paraphrase else
                        f"Who was assigned {task} at {hour} UTC?")
        elif category == "insufficient":
            add(assignment(other, alternate))
            question = f"Who was assigned {task} at {hour} UTC?"
        else:
            a = add(assignment(task, person))
            add(assignment(other, alternate))
            add(assignment(task, alternate, second, f"{(int(hour[:2]) + 1) % 24:02d}:00"), second)
            question = (f"Who received {task} at {hour} UTC?" if paraphrase else
                        f"Who was assigned {task} at {hour} UTC?")
            answer, evidence = person, [a]
        # Near matches share the project name, time, speaker, or condition.
        # None changes the answer to the requested proposition.
        for j in range(rng.randrange(6, 13)):
            near = f"{task} Annex {_label(j).title()}"
            if category == "elapsed":
                if j % 2:
                    add(f"At {day.isoformat()} UTC, {speaker} started {near}.")
                else:
                    add(f"At {day.isoformat()} UTC, {speaker} ended {near}.")
            elif category == "conditional":
                if j % 2:
                    add(f"If {condition}, {near} is assigned to {alternate}.")
                else:
                    add(f"If the backup for annex {_label(j).title()} arrives, {task} is assigned to {alternate}.")
            elif j % 2:
                add(assignment(near, alternate, speaker))
            else:
                wrong_hour = f"{(int(hour[:2]) + 1 + j) % 24:02d}:00"
                add(assignment(task, alternate, speaker, wrong_hour))
        rng.shuffle(notes)
        result.append({"id": f"dev-{seed}-{i}", "input": {"question": question, "notes": notes},
                       "expected": {"answer": answer, "evidence": evidence}, "category": category})
    return result


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--seed", type=int, default=1)
    parser.add_argument("--count", type=int, default=64)
    args = parser.parse_args()
    print(json.dumps({"schema": "athena.cases.v1", "cases": cases(args.seed, args.count)}, indent=2))
