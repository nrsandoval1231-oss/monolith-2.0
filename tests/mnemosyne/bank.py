"""Seeded, synthetic development conversations for open-language recall.

Every case is independently generated. Expected answers and evidence locations
are constructed alongside the facts and never inserted in conversation text.
"""
import argparse
import json
import random
from datetime import datetime, timedelta, timezone

PEOPLE = ("Mara", "Devon", "Inez", "Tomas", "Nadia", "Owen", "Leila", "Pavel",
          "Rosa", "Amir", "Tessa", "Hugo", "Nora", "Felix", "Ada", "Emil")
EVENTS = ("pottery", "weaving", "drawing", "sewing", "printmaking", "carving",
          "painting", "bookbinding", "mosaic", "basketry", "ceramics", "collage")
PLACES = ("Maple Hall", "Cedar House", "Birch Studio", "Willow Room", "Elm Center",
          "Ash Pavilion", "Pine Annex", "Oak Lodge", "Ivy Gallery", "Fern Hall")
KINDS = ("assignment", "correction", "attribution", "quantity", "difference",
         "elapsed", "conditional", "chain", "sequence", "ambiguity", "missing",
         "scope", "inventory", "reservation", "speaker", "approval", "updated_chain")


def make_case(rng, kind, ordinal):
    p, other, third = rng.sample(PEOPLE, 3)
    event, distraction = rng.sample(EVENTS, 2)
    place, alternate, spare = rng.sample(PLACES, 3)
    n, m = rng.sample(range(7, 38), 2)
    variant = rng.randrange(3)
    start = datetime(2024, 1, 1, 12, tzinfo=timezone.utc) + timedelta(days=rng.randrange(480))
    # Each entry is (speaker, utterance, evidence). The second turn is a neutral acknowledgment.
    U = lambda s, evidence=True: ("user", s, evidence)
    A = lambda s, evidence=True: ("assistant", s, evidence)
    choose = lambda a, b, c: (a, b, c)[variant]
    distract = U(choose(
        f"Separately, the {distraction} workshop is at {spare}.",
        f"For the {distraction} session, put down {spare}.",
        f"The venue for {distraction} is {spare}, by the way."), False)
    if kind == "assignment":
        q = choose(f"Who is coordinating the {event} workshop?", f"Who's taking care of {event}?",
                   f"Remind me who is in charge of the {event} session.")
        facts = [U(choose(f"{p} is coordinating the {event} workshop.",
                          f"I put {p} in charge of {event}.",
                          f"{p} will be our point person for the {event} session.")),
                 U(f"{other} is coordinating {distraction}.", False)]
        answer = p
    elif kind == "correction":
        q = choose(f"Who is coordinating {event} now?", f"Who ended up in charge of {event}?",
                   f"What's the current lead for the {event} workshop?")
        facts = [U(f"{other} is coordinating the {event} workshop."),
                 U(choose(f"Correction: {p} took over {event} from {other}.",
                          f"Change of plan for {event}: {p} is the coordinator now, replacing {other}.",
                          f"I had the {event} lead wrong. It is {p}, not {other}.")),
                 U(f"{third} is coordinating {distraction}.", False)]
        answer = p
    elif kind == "attribution":
        q = choose(f"Who reported that {event} was moving to {place}?",
                   f"Who told me about the move of {event} to {place}?",
                   f"Who was the source of the venue change for {event} to {place}?")
        facts = [U(f"{other} asked whether {event} might move to {alternate}.", False),
                 U(choose(f"{p} told me {event} was moving to {place}.",
                          f"According to {p}, the {event} workshop has moved to {place}.",
                          f"The message about moving {event} to {place} came from {p}."))]
        answer = p
    elif kind == "quantity":
        q = choose(f"How many kits did we receive for {event} altogether?",
                   f"What's the total number of {event} kits received?",
                   f"Across both deliveries, how many kits arrived for {event}?")
        facts = [U(choose(f"The first {event} delivery brought {n} kits.",
                          f"We received {n} kits for {event} in the morning.",
                          f"The morning shipment for {event} contained {n} kits.")),
                 U(f"The {distraction} delivery brought {n + m} kits.", False),
                 U(choose(f"The second {event} delivery brought {m} more kits.",
                          f"Another {m} kits arrived for {event} in the afternoon.",
                          f"The afternoon shipment added {m} kits for {event}."))]
        answer = str(n + m)
    elif kind == "difference":
        q = choose(f"How many more seats does {place} have than {alternate}?",
                   f"What's the difference in seat counts between {place} and {alternate}?",
                   f"By how many seats is {place} larger than {alternate}?")
        facts = [U(f"{place} seats {n + m} people."),
                 U(f"{spare} seats {n + m + 3} people.", False),
                 U(f"{alternate} has seating for {n} people.")]
        answer = str(m)
    elif kind == "elapsed":
        gap = rng.randrange(2, 28)
        end = start + timedelta(days=gap)
        q = choose(f"How many days elapsed between booking and holding {event}?",
                   f"How many days passed from the {event} booking to the workshop?",
                   f"What's the day gap between the {event} booking and the actual session?")
        facts = [U(choose(f"I booked {event} on {start.date().isoformat()}.",
                          f"The {event} booking was made on {start.date().isoformat()}.",
                          f"On {start.date().isoformat()} I reserved the workshop for {event}.")),
                 U(f"We held {distraction} on {(start + timedelta(days=1)).date().isoformat()}.", False),
                 U(choose(f"We held {event} on {end.date().isoformat()}.",
                          f"The {event} workshop actually took place on {end.date().isoformat()}.",
                          f"{event} went ahead on {end.date().isoformat()}."))]
        answer = str(gap)
    elif kind == "conditional":
        q = choose(f"Whose approval is needed before we can confirm {event}?",
                   f"Who has to sign off before {event} can be confirmed?",
                   f"Who must approve the {event} booking first?")
        facts = [U(choose(f"We can confirm {event} only after {p} approves it.",
                          f"{p} must sign off before we confirm the {event} workshop.",
                          f"The {event} booking is subject to approval from {p}.")),
                 U(f"{other} approved the {distraction} booking.", False)]
        answer = p
    elif kind == "chain":
        q = choose(f"Which venue is the workshop coordinated by {p} using?",
                   f"Where is {p}'s workshop taking place?",
                   f"What room is booked for the session {p} is coordinating?")
        facts = [U(f"{p} is coordinating {event}."),
                 U(f"{other} is coordinating {distraction}.", False),
                 U(choose(f"The {event} workshop is booked at {place}.",
                          f"We've reserved {place} for {event}.",
                          f"{event} will take place at {place}."))]
        answer = place
    elif kind == "sequence":
        q = choose(f"Which workshop happened first, {event} or {distraction}?",
                   f"Did {event} or {distraction} take place earlier?",
                   f"Of {event} and {distraction}, which was held first?")
        facts = [U(f"We held {event} on {start.date().isoformat()}."),
                 U(f"We held {distraction} on {(start + timedelta(days=3)).date().isoformat()}.")]
        answer = event
    elif kind == "ambiguity":
        q = choose(f"Which of the two {event} sessions did {p} attend?",
                   f"Which {event} session was {p} at?",
                   f"Was {p} at the early or late {event} workshop?")
        facts = [U(f"There were two {event} sessions, one early and one late."),
                 U(f"{p} attended a {event} session, but I don't know which one."),
                 U(f"{other} attended the early {distraction} session.", False)]
        answer = None
    elif kind == "missing":
        q = choose(f"Who paid for the {event} supplies?", f"Who covered the cost of the {event} materials?",
                   f"Do you know who paid for {event} supplies?")
        facts = [U(f"{p} ordered the supplies for {event}."),
                 U(f"{other} paid for the {distraction} supplies.", False)]
        answer = None
    elif kind == "scope":
        q = choose(f"Who is authorized to collect the {event} supplies?",
                   f"Who may pick up the supplies for {event}?",
                   f"Who has permission to collect the {event} materials?")
        facts = [U(f"{p} is authorized to collect the {event} supplies."),
                 U(f"{other} is authorized to collect the {distraction} supplies.", False)]
        answer = p
    elif kind == "inventory":
        q = choose(f"How many {event} kits remain after the handout?",
                   f"After handing out {m} kits, how many {event} kits are left?",
                   f"What's left of the {event} kits once the handout is done?")
        facts = [U(f"We started with {n + m} {event} kits."),
                 U(f"We handed out {n + m} kits for {distraction}.", False),
                 U(f"We handed out {m} of the {event} kits.")]
        answer = str(n)
    elif kind == "reservation":
        q = choose(f"Where is {event} booked now?", f"What's the current venue for {event}?",
                   f"Where should I go for the {event} workshop now?")
        facts = [U(f"{event} was booked at {alternate}."),
                 U(choose(f"We moved the {event} booking to {place}.",
                          f"The reservation for {event} is now at {place} instead.",
                          f"Please update {event}: the new venue is {place}.")),
                 U(f"{distraction} remains at {spare}.", False)]
        answer = place
    elif kind == "speaker":
        q = choose(f"Which of us suggested using {place} for {event}?",
                   f"Was it you or me who proposed {place} for the {event} workshop?",
                   f"Who first suggested {place} for {event}, you or I?")
        if variant == 1:
            facts = [A(f"I suggest using {place} for {event}."),
                     U(f"I would use {alternate} for {distraction}.", False)]
            answer = "assistant"
        else:
            facts = [U(f"Let's use {place} for {event}."),
                     A(f"For {distraction}, we could use {alternate}.", False)]
            answer = "user"
    elif kind == "approval":
        q = choose(f"Who actually approved the {event} booking?",
                   f"Who gave final approval for {event}?",
                   f"Whose sign-off did the {event} booking receive?")
        facts = [U(f"{p} was asked to approve {event}."),
                 U(choose(f"{other} gave final approval for {event}.",
                          f"The {event} booking was signed off by {other}.",
                          f"Approval for {event} came from {other}, not {p}.")),
                 U(f"{third} approved the {distraction} booking.", False)]
        answer = other
    elif kind == "updated_chain":
        q = choose(f"Where is the workshop that {p} coordinates now?",
                   f"Which venue is currently booked for {p}'s workshop?",
                   f"Where should I go for the session {p} is leading?")
        facts = [U(f"{p} coordinates {event}."),
                 U(f"{event} was booked at {alternate}."),
                 U(choose(f"We moved {event} to {place}.",
                          f"The new venue for {event} is {place}.",
                          f"{event} will use {place} instead of {alternate}.")),
                 U(f"{other} coordinates {distraction} at {spare}.", False)]
        answer = place
    else:
        raise ValueError(kind)

    if kind == "sequence" and variant != 0:
        facts.reverse()
    if kind == "elapsed" and variant == 2:
        facts.reverse()
    facts.insert(rng.randrange(len(facts) + 1), distract)
    history, required = [], []
    # Some reports come from the assistant, preserving actual speaker attribution.
    for i, (speaker, content, needed) in enumerate(facts):
        captured = start + timedelta(days=32 + i * 2)
        turns = [{"role": speaker, "content": content}]
        if speaker == "user":
            turns.append({"role": "assistant", "content": rng.choice(
                ("Understood.", "I see.", "Got it.", "Thanks for the update."))})
        else:
            turns.append({"role": "user", "content": rng.choice(
                ("Thanks.", "Understood.", "Okay."))})
        history.append({"capturedAt": captured.isoformat(timespec="milliseconds").replace("+00:00", "Z"),
                        "turns": turns})
        if needed:
            required.append({"session": i, "turn": 0})
    return {"id": f"dev-{ordinal:04d}", "category": kind, "question": q,
            "history": history, "expected": answer, "required": required}


def generate(seed, count):
    if count < 0:
        raise ValueError("count must be nonnegative")
    rng = random.Random(seed)
    kinds = list(KINDS)
    output = []
    while len(output) < count:
        rng.shuffle(kinds)
        for kind in kinds:
            if len(output) == count:
                break
            output.append(make_case(rng, kind, len(output)))
    return output


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--seed", type=int, required=True)
    parser.add_argument("--count", type=int, default=96)
    args = parser.parse_args()
    if args.count < 0:
        parser.error("--count must be nonnegative")
    print(json.dumps(generate(args.seed, args.count), ensure_ascii=False))


if __name__ == "__main__":
    main()
