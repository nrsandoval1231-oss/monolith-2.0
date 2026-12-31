"""Offline synthetic scheduling dialogues. Python 3.12, standard library only."""

import argparse
import hashlib
import json
import math
import random
import re
from collections import Counter
from datetime import date, timedelta
from pathlib import Path

VERSION = 1
SEED = 824311
# Each bank owns its people, activities, venues, turns and question templates.
# No corpus, file or network inputs. The fourth bank is reserved for a fresh run.
BANKS = {
    "train": (
        "Ari Noor Maya Callum Inez Rowan Zoya Mateo Kai Talia Felix Beth",
        "pottery sale|puppet show|quilt swap|mural walk|dance class|poetry reading|textile fair|portrait session|woodcut lesson|choir rehearsal|drum circle|flute recital",
        "Alder Cedar Maple Cypress Elm Birch Pine Walnut Ash Willow",
        "I caught up with {n} about the {p}. I booked {v} for {t} and put down {h} helpers.|For the {p} with {n}, my arrangement is {h} helpers at {v}, beginning at {t}.|The {p} is coming together. I told {n} we're starting at {t} in {v} with {h} helpers.",
        "I'd suggest {v} at {t} with {h} helpers for the {p} with {n}.|My alternative for {n} and the {p} would be {h} helpers, a {t} start and {v} as the venue.|For the {p} with {n}, consider moving to {v}, starting at {t} and bringing {h} helpers.",
        "The sign painter needs a decision before printing|A few visitors are travelling by coach|The musicians will need time to unpack|The community centre has changed its hours|We're saving the front row for families",
        "Check where the queue will form|Allow time for a sound check|Leave room for a display table|Give the ticket desk a printed schedule|Test the lights before opening",
        [
            "What {a} did I book for the {p} with {n}?|I remember talking to {n} about the {p}. What {a} did I settle on?",
            "What {a} did you suggest for {n}'s {p}?|For the {p} with {n}, can you remind me of your proposed {a}?",
            "Which {a} did I pick for the {p} with {n} and what was your alternative?",
            "What's my latest {a} for the {p} with {n} after all the changes?",
            "List my choices of {a} for every {p} with {n} in date order.",
            "The day before {d}, what {a} did I mention for the {p} with {n}?",
            "For my {p} with {n}, compare my original and final {a}.",
            "When I mentioned {n}, did I give a specific {a} for the {p}?",
        ],
    ),
    "dev": (
        "Amal Vera Piper Leon Suki Emil Evie Flynn Petra Luca Ravi Mei",
        "trail cleanup|tree census|bird count|seed exchange|compost workshop|pond survey|garden tour|flower market|orchard visit|habitat talk|river patrol|reef briefing",
        "Brook Hill Moss Canyon Lake Coast Bay Valley River Forest",
        "Our {p} coordinator {n} now has my plan. We'll meet at {v} at {t}, with {h} volunteers.|I've signed up {h} volunteers for the {p} alongside {n}. Our meeting point is {v} and we gather at {t}.",
        "Another possibility for the {p} alongside {n} is to gather {h} volunteers in {v} at {t}.|I'd have {n} try a different setup for the {p}. Aim for {t} in {v} and recruit {h} volunteers.",
        "Some paths are closed for repairs|The weather looks unpredictable|The ranger has maps to share|Local schools want to join us|We have a box of spare gloves",
        "Mark the route clearly|Bring water for the group|Review the forecast in advance|Pair up first time visitors|Set aside time for questions",
        [
            "In my plans alongside {n} for the {p}, what was the {a}?",
            "Can you recall the {a} you recommended when {n} and I discussed the {p}?",
            "How did your recommendation on {a} differ from mine for {n}'s {p}?",
            "After revising the {p} arrangements with {n}, which {a} am I using now?",
            "Give me a timeline of the {a} I chose each time I organised a {p} alongside {n}.",
            "Look back one day from {d}. Which {a} was in my plan for {n}'s {p}?",
            "For the {p} alongside {n}, how did my {a} change from first to last?",
            "Is there a record of my chosen {a} for the {p} alongside {n}?",
        ],
    ),
    "sealed": (
        "Tess Jana Min Yusuf Quinn Lena Raj Otto Nia Pablo Cleo Anya",
        "robotics demo|coding meetup|hardware clinic|map sprint|repair cafe|privacy seminar|data tutorial|circuit lab|design critique|network training|prototype pitch|software showcase",
        "Quartz Coral Flint Jade Opal Granite Slate Amber Ruby Onyx",
        "My schedule for the {p} lists {v}, {t} and {h} assistants. I've sent that to {n}.|I just confirmed with {n} that the {p} kicks off at {t}. I reserved {v} and asked {h} assistants to join.",
        "You could switch the {p} to {v} with {h} assistants at {t} if {n} agrees.|Here's my pitch for the {p} you mentioned with {n}. Try {t}, hire {h} assistants and use {v}.",
        "Two laptops need updates|The projector is still in storage|A sponsor asked for a slide deck|Students are requesting a recording|I'm borrowing extra adapters",
        "Have a backup cable handy|Print a quick reference sheet|Make sure everyone can see the screen|Schedule a practice run|Try the demo offline first",
        [
            "Regarding the {p}, which {a} did I confirm with {n}?",
            "When we talked through the {p} for {n}, what was your advice about {a}?",
            "Remind me of both the {a} I sent {n} for the {p} and the one you pitched.",
            "Where did I end up on {a} in the most recent schedule for {n}'s {p}?",
            "Pull together all my {a} decisions for the {p} involving {n}, earliest first.",
            "What did I tell you about {a} for {n}'s {p} on the eve of {d}?",
            "Show me the {a} in my earliest and newest schedules for {n}'s {p}.",
            "Can we tell what {a} I confirmed with {n} regarding the {p}?",
        ],
    ),
    "fresh": (
        "Arun Astrid Blake Dario Hana Iris Joel Keira Milo Theo Zara Remy",
        "bake off|soup drive|coffee tasting|picnic lunch|recipe contest|supper club|brunch service|pastry course|bread festival|cooking lesson|tea ceremony|catering trial",
        "Basil Pepper Sage Ginger Olive Lemon Clove Mint Peach Plum",
        "I've lined up {h} hosts for the {p} I'm running with {n}. Doors open at {t} at {v}.|I promised {n} we'd hold the {p} at {v} from {t}. There will be {h} hosts.",
        "For {n}'s {p} I'd go with {v} instead and invite {h} hosts to begin at {t}.|My vote for the {p} you're running with {n} goes to {v}, {h} hosts and doors at {t}.",
        "The menu is nearly ready|Our supplier needs advance notice|Some guests have allergies|There's a long waiting list|We may need another oven",
        "Keep a list of ingredients|Plan for leftovers|Confirm the delivery window|Label each serving station|Leave time to clean the kitchen",
        [
            "What was the agreed {a} I gave {n} when planning our {p}?",
            "Which {a} got your vote as we considered the {p} with {n}?",
            "Tell me my promised {a} and your counterproposal for the {p} with {n}.",
            "I kept changing the {a} for our {p} with {n}. What's my last decision?",
            "Walk me through each {a} I promised {n} across the different {p} plans.",
            "Taking {d} as a reference, what {a} was I going with for {n}'s {p} the previous day?",
            "How does the {a} I initially promised {n} for our {p} compare to my last choice?",
            "Have I shared an agreed {a} for the {p} that {n} and I are running?",
        ],
    ),
}

INTENTS = ("owner", "advice", "exchange", "latest", "list", "relative", "change", "absent")
ATTRIBUTES = ("venue", "start time", "staff count")


def digest(data):
    return hashlib.sha256(data).hexdigest()


def tokens(text):
    return re.findall(r"\w+", text.casefold())


def rank(question, items, rng):
    """Noisy retrieval using only public text. Noise and ties are seeded."""
    query = set(tokens(question))
    documents = [Counter(tokens(" ".join(item["turns"]))) for item in items]
    weights = {w: math.log((len(items) + 1) / (1 + sum(w in d for d in documents)))
               for w in sorted(query)}
    scores = [sum(weight * min(2, d[w]) for w, weight in weights.items())
              + rng.gauss(0, 1.5) for d in documents]
    return sorted(range(len(items)), key=lambda i: -scores[i])


def dialogue(rng, bank, intent):
    people, projects, venues, owner, advice, concerns, tips, queries = bank
    names, topics, sites = people.split(), projects.split("|"), venues.split()
    n, p = rng.choice(names), rng.choice(topics)
    others = [v for v in names if v != n]
    alternatives = [v for v in topics if v != p]
    days = sorted(rng.sample(range(90), 12))
    start = date(2018, 1, 1) + timedelta(days=rng.randrange(2500))
    count = {"latest": 3, "list": rng.choice([2, 3, 4]), "relative": 3,
             "change": 3, "absent": 0}.get(intent, 1)
    matches = sorted(rng.sample(range(12), count))
    target = rng.choice(matches) if matches else None
    query = rng.choice(queries[INTENTS.index(intent)].split("|")).format(
        n=n, p=p, a=rng.choice(ATTRIBUTES),
        d=(start + timedelta(days=days[target] + 1)).strftime("%d %B %Y") if count else "")
    wanted = {"relative": [target], "latest": matches[-1:],
              "change": matches[::2]}.get(intent, matches)
    # Distinct commitments and suggestions for each successive matching event.
    values = [rng.sample(pop, 2 * count) for pop in (sites, range(8, 21), range(2, 16))]
    items, labels = [], []
    for i, day in enumerate(days):
        turns = []
        shift = rng.randrange(2)
        for j in range(2):
            match = i in matches and j == shift
            if match:
                person, activity = n, p
                idx = matches.index(i) * 2
                slots = [v[idx:idx + 2] for v in values]
            else:
                # Never combine the two anchors accidentally in a distractor.
                mode = rng.randrange(4)
                person = n if mode == 0 else rng.choice(others)
                activity = p if mode == 1 else rng.choice(alternatives)
                slots = [rng.sample(pop, 2) for pop in (sites, range(8, 21), range(2, 16))]
            for side, (speaker, patterns, details) in enumerate(
                    (("You", owner, concerns), ("ChatGPT", advice, tips))):
                if match and i in wanted and (intent == "exchange" or side == int(intent == "advice")):
                    labels.append((i, len(turns)))
                core = rng.choice(patterns.split("|")).format(
                    n=person, p=activity, v=slots[0][side] + " Hall",
                    t=f"{slots[1][side]:02d}:00", h=slots[2][side])
                extra = [s + "." for s in rng.sample(details.split("|"), rng.choice([0, 1, 2, 4]))]
                extra.insert(rng.randrange(len(extra) + 1), core)
                turns.append(f"{speaker}: " + " ".join(extra))
        items.append({"day": (start + timedelta(days=day)).isoformat(), "turns": turns})
    order = rank(query, items, rng)
    return {"question": query, "items": [items[i] for i in order],
            "positives": sorted([order.index(i), turn] for i, turn in labels)}


class Unique:
    """Lossless integer bitsets for exact comparisons with all accepted rows."""
    def __init__(self):
        self.index = {}
        self.sets = []
        self.exact = set()

    def check(self, text):
        words = tokens(text)
        key = digest(" ".join(words).encode())
        if key in self.exact:
            return "duplicate", None
        bits = 0
        for term in set(zip(words, words[1:], words[2:])):
            bits |= 1 << self.index.setdefault(term, len(self.index))
        size = bits.bit_count()
        for previous, length in self.sets:
            if 5 * min(size, length) < 4 * max(size, length):
                continue
            # intersection / (size + length - intersection) >= 4/5
            if 9 * (previous & bits).bit_count() >= 4 * (size + length):
                return "near", None
        return None, (key, bits, size)

    def add(self, data):
        key, bits, size = data
        self.exact.add(key)
        self.sets.append((bits, size))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("out", type=Path)
    parser.add_argument("--fresh-seed", type=int)
    args = parser.parse_args()
    seed = SEED if args.fresh_seed is None else args.fresh_seed
    partitions = {"train": 1200, "dev": 250, "sealed": 250} if args.fresh_seed is None else {"fresh": 250}
    args.out.mkdir(exist_ok=True, parents=True)
    banks = list(BANKS.values())
    for i, bank in enumerate(banks):
        for previous in banks[:i]:
            for field in range(8):
                def values(b):
                    if field == 7:
                        return set("|".join(b[field]).split("|"))
                    return set(b[field].split(None if field in (0, 2) else "|"))
                if values(bank) & values(previous):
                    raise ValueError(f"shared vocabulary or template in field {field}")
    report = {"version": VERSION, "seed": seed, "generator_sha256": digest(Path(__file__).read_bytes()),
              "bank_overlaps": 0, "accepted_duplicate_questions_or_histories": 0,
              "accepted_near_duplicate_questions_or_histories": 0,
              "near_duplicate_threshold": "word trigram set Jaccard >= 0.8",
              "partitions": {}}
    questions, histories = Unique(), Unique()
    for split, total in partitions.items():
        rng = random.Random(f"{VERSION}:{seed}:{split}")
        rejected, counts = Counter(), Counter()
        schedule = [INTENTS[i % len(INTENTS)] for i in range(total)]
        rng.shuffle(schedule)
        path = args.out / f"{split}.jsonl"
        with path.open("w", encoding="utf8", newline="\n") as output:
            for intent in schedule:
                for attempt in range(1000):
                    row = dialogue(rng, BANKS[split], intent)
                    error, q = questions.check(row["question"])
                    if error:
                        rejected["question_" + error] += 1
                        continue
                    error, h = histories.check(" ".join(turn for item in row["items"] for turn in item["turns"]))
                    if error:
                        rejected["history_" + error] += 1
                        continue
                    questions.add(q)
                    histories.add(h)
                    break
                else:
                    raise ValueError(f'Insufficient distinct {split} questions for {intent}')
                assert bool(row["positives"]) == (intent != "absent")
                counts[intent] += 1
                output.write(json.dumps(row, separators=(",", ":")) + "\n")
        report["partitions"][split] = {"rows": total, "intents": counts, "rejections": rejected,
                                       "sha256": digest(path.read_bytes())}
    (args.out / "generator.json").write_text(json.dumps(report, sort_keys=True, indent=2) + "\n")
    print(json.dumps(report, sort_keys=True))


if __name__ == "__main__":
    main()
