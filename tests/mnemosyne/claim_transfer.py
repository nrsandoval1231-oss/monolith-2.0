"""Independent synthetic transfer bank for exposed development evaluation."""

import argparse
import json
import random
import sys
from pathlib import Path


# Each fact contains a question clause, an evidence sentence and its answer span.
ROWS = (
    ("bakery", "Juniper loaf",
     ("what flour goes into it", "Juniper loaf uses spelt flour.", "spelt flour"),
     ("when it comes out of the oven", "Juniper loaf comes out at six thirty.", "six thirty")),
    ("bakery", "Marigold tart",
     ("who prepares the filling", "Dara prepares the Marigold tart filling.", "Dara"),
     ("what fruit it contains", "Marigold tart contains apricots.", "apricots")),
    ("bakery", "Pebble rolls",
     ("how many go in a bag", "A bag holds seven Pebble rolls.", "seven"),
     ("where the bags are displayed", "Pebble rolls are displayed by the register.", "by the register")),
    ("bakery", "Saffron cake",
     ("what glaze it gets", "Saffron cake gets a lemon glaze.", "lemon glaze"),
     ("who cuts the slices", "Milo cuts the Saffron cake slices.", "Milo")),
    ("transit", "Willow shuttle",
     ("where it starts", "Willow shuttle starts at Elm terminal.", "Elm terminal"),
     ("who dispatches it", "Nadia dispatches the Willow shuttle.", "Nadia")),
    ("transit", "Cobalt tram",
     ("which platform it uses", "Cobalt tram uses platform four.", "platform four"),
     ("when it departs", "Cobalt tram departs at 08:20.", "08:20")),
    ("transit", "Maple ferry",
     ("what fare it charges", "Maple ferry charges three tokens.", "three tokens"),
     ("where tickets are sold", "Maple ferry tickets are sold at East kiosk.", "East kiosk")),
    ("transit", "Quartz bus",
     ("who drives it", "Rafi drives the Quartz bus.", "Rafi"),
     ("where it turns around", "Quartz bus turns around at Hill square.", "Hill square")),
    ("household", "Birch washer",
     ("what cycle it uses", "Birch washer uses the gentle cycle.", "gentle cycle"),
     ("who services it", "Etta services the Birch washer.", "Etta")),
    ("household", "Cedar lamp",
     ("what bulb it takes", "Cedar lamp takes an amber bulb.", "amber bulb"),
     ("where its switch is", "Cedar lamp has its switch under the shade.", "under the shade")),
    ("household", "Dahlia thermostat",
     ("what its schedule field contains", "Dahlia thermostat schedule field contains the literal null.", "null"),
     ("who set it up", "Hugo set up the Dahlia thermostat.", "Hugo")),
    ("household", "Elm vacuum",
     ("where its filter is stored", "Elm vacuum filter is stored in the hall cupboard.", "hall cupboard"),
     ("when it is emptied", "Elm vacuum is emptied each Sunday.", "each Sunday")),
    ("sports", "Falcon relay",
     ("who runs the first leg", "Inez runs the first leg of Falcon relay.", "Inez"),
     ("where the exchange zone starts", "Falcon relay exchange zone starts at the red cone.", "red cone")),
    ("sports", "Granite match",
     ("who referees it", "Pavel referees the Granite match.", "Pavel"),
     ("when warmup begins", "Granite match warmup begins at 15:10.", "15:10")),
    ("sports", "Harbor regatta",
     ("what flag signals the start", "Harbor regatta starts on the striped flag.", "striped flag"),
     ("where crews check in", "Harbor regatta crews check in at Pier nine.", "Pier nine")),
    ("sports", "Indigo meet",
     ("what lane the team uses", "Indigo meet team uses lane six.", "lane six"),
     ("who records the times", "Suri records the Indigo meet times.", "Suri")),
)


def generate(seed):
    rng = random.Random(seed)
    order = list(range(len(ROWS)))
    rng.shuffle(order)
    bank, labels = [], []
    for index, row_index in enumerate(order):
        domain, entity, first, second = ROWS[row_index]
        # The last entry in each domain lacks one answer. The second entry
        # carries a superseded draft before the current answer.
        unknown = row_index % 4 == 3
        corrected = row_index % 4 == 1
        facts = [first, second]
        question_order = [0, 1]
        if rng.randrange(2):
            question_order.reverse()
        clauses = [facts[k][0] for k in question_order]
        question = f"For {entity}, {clauses[0]} and {clauses[1]}?"
        if rng.randrange(2):
            question = f"Could you tell me, for {entity}, {clauses[0]} and {clauses[1]}?"
        session_order = [0, 1]
        rng.shuffle(session_order)
        history, refs = [], [None, None]
        for k in session_order:
            clause, sentence, value = facts[k]
            if corrected and k == 0:
                history.append({"capturedAt": f"2026-06-{len(history) + 10:02d}T08:00:00Z",
                                "turns": [{"role": "user", "content":
                                           f"The draft for {entity} has this detail pending."}]})
                sentence = f"Correction. {sentence}"
            if unknown and k == 1:
                sentence = f"The {domain} log for {entity} gives no answer to: {clause}."
            role = rng.choice(("user", "assistant"))
            turns = [{"role": role, "content": sentence}]
            if rng.randrange(2):
                turns.insert(0, {"role": "user", "content":
                                 f"The separate {domain} schedule is still being checked."})
            refs[k] = {"session": len(history), "turn": len(turns) - 1}
            history.append({"capturedAt": f"2026-06-{len(history) + 10:02d}T08:00:00Z",
                            "turns": turns})
        ident = f"claim-transfer-{seed}-{index:04d}"
        values = [first[2], None if unknown else second[2]]
        # Full sentences preserve the requested order in the reference answer.
        sentences = [facts[k][1] for k in question_order]
        bank.append({"id": ident, "category": "multi_claim_" + domain, "question": question,
                     "history": history, "expected": None if unknown else " ".join(sentences),
                     "required": [refs[k] for k in question_order]})
        labels.append({"id": ident, "claims": [
            {"value": values[k], **refs[k]} for k in question_order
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
