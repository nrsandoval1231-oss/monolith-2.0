"""Exposed synthetic two-fact provenance cases. Each session contains one turn."""
import argparse
import json
import random
import sys
from pathlib import Path

# Domain, target, neighbor, shared designation, and two (question, sentence, value) facts.
ROWS = (
    ("archives", "Aster ledger", "Birch ledger", "blue", ("Who bound {}?", "Lena bound {}.", "Lena"), ("Where is {} stored?", "{} is stored in cabinet nine.", "cabinet nine")),
    ("archives", "Cairn folio", "Dune folio", "red", ("Who catalogued {}?", "Omar catalogued {}.", "Omar"), ("What seal does {} carry?", "{} carries a wax seal.", "wax seal")),
    ("archives", "Ember register", "Flint register", "green", ("When was {} checked?", "{} was checked on Monday.", "Monday"), ("Which shelf holds {}?", "Shelf eleven holds {}.", "Shelf eleven")),
    ("archives", "Garnet index", "Hazel index", "white", ("Who reviewed {}?", "Nora reviewed {}.", "Nora"), ("What binding does {} have?", "{} has a cloth binding.", "cloth binding")),
    ("archives", "Ivory atlas", "Juniper atlas", "amber", ("Who scanned {}?", "Pavel scanned {}.", "Pavel"), ("What cover does {} have?", "{} has a leather cover.", "leather cover")),
    ("archives", "Kestrel map", "Linden map", "violet", ("When was {} indexed?", "{} was indexed on Friday.", "Friday"), ("Where is {} kept?", "{} is kept in vault six.", "vault six")),
    ("gardens", "Iris bed", "Jade bed", "striped", ("Who planted {}?", "Eli planted {}.", "Eli"), ("What mulch covers {}?", "{} has pine mulch.", "pine mulch")),
    ("gardens", "Kelp tray", "Larch tray", "round", ("When was {} watered?", "{} was watered on Tuesday.", "Tuesday"), ("Where is {} kept?", "{} is kept in greenhouse four.", "greenhouse four")),
    ("gardens", "Moss plot", "Nettle plot", "square", ("Who checks {}?", "Asha checks {}.", "Asha"), ("What soil does {} use?", "{} uses loam soil.", "loam soil")),
    ("gardens", "Olive pot", "Poppy pot", "plain", ("What fertilizer does {} receive?", "{} receives kelp meal.", "kelp meal"), ("When is {} moved?", "{} is moved at noon.", "noon")),
    ("gardens", "Quince bed", "Rose bed", "silver", ("Who pruned {}?", "Tariq pruned {}.", "Tariq"), ("What edging does {} have?", "{} has stone edging.", "stone edging")),
    ("gardens", "Sage tray", "Thyme tray", "narrow", ("When was {} planted?", "{} was planted on Sunday.", "Sunday"), ("Where is {} displayed?", "{} is displayed in courtyard seven.", "courtyard seven")),
    ("theaters", "Quartz rehearsal", "Reed rehearsal", "matinee", ("Who cues {}?", "Tessa cues {}.", "Tessa"), ("Where is {} held?", "{} is held in studio two.", "studio two")),
    ("theaters", "Slate production", "Thyme production", "comedy", ("Who directs {}?", "Vik directs {}.", "Vik"), ("What backdrop does {} use?", "{} uses a canvas backdrop.", "canvas backdrop")),
    ("theaters", "Umber show", "Velvet show", "evening", ("When does {} open?", "{} opens on Thursday.", "Thursday"), ("Who briefs {}?", "Mira briefs {}.", "Mira")),
    ("theaters", "Wren staging", "Yarrow staging", "touring", ("What prop marks {}?", "{} uses a brass lantern.", "brass lantern"), ("Where is {} rehearsed?", "{} is rehearsed in hall six.", "hall six")),
    ("theaters", "Ash recital", "Beech recital", "solo", ("Who introduces {}?", "Ravi introduces {}.", "Ravi"), ("What lighting does {} use?", "{} uses amber lighting.", "amber lighting")),
    ("theaters", "Cedar revue", "Elm revue", "festival", ("When does {} begin?", "{} begins at dusk.", "dusk"), ("Where is {} staged?", "{} is staged in theater three.", "theater three")),
    ("shipping", "Amber parcel", "Bronze parcel", "fragile", ("Who packed {}?", "Jules packed {}.", "Jules"), ("Where does {} go?", "{} goes to depot eight.", "depot eight")),
    ("shipping", "Coral crate", "Denim crate", "sealed", ("What label does {} carry?", "{} carries a linen label.", "linen label"), ("When was {} weighed?", "{} was weighed at dawn.", "dawn")),
    ("shipping", "Ecru pallet", "Fawn pallet", "heavy", ("Who inspected {}?", "Rina inspected {}.", "Rina"), ("Where is {} staged?", "{} is staged in bay five.", "bay five")),
    ("shipping", "Gilt bundle", "Haze bundle", "small", ("When is {} collected?", "{} is collected on Saturday.", "Saturday"), ("Who signs for {}?", "Noel signs for {}.", "Noel")),
    ("shipping", "Indigo carton", "Jasper carton", "tall", ("Who sealed {}?", "Mason sealed {}.", "Mason"), ("What strap does {} use?", "{} uses a nylon strap.", "nylon strap")),
    ("shipping", "Khaki case", "Lilac case", "flat", ("When was {} dispatched?", "{} was dispatched at midnight.", "midnight"), ("Where is {} delivered?", "{} is delivered to terminal four.", "terminal four")),
)

# Alternative values preserve the type of each fact for the neighboring record.
ALTERNATIVES = (
    ("Mara", "cabinet two"), ("Ivo", "paper seal"), ("Tuesday", "Shelf three"),
    ("Ada", "silk binding"), ("Dario", "linen cover"), ("Monday", "vault one"),
    ("Niko", "cedar mulch"), ("Friday", "greenhouse two"), ("Sana", "sandy soil"),
    ("bone meal", "dawn"), ("Leah", "wood edging"), ("Thursday", "courtyard one"),
    ("Hana", "studio five"), ("Oren", "linen backdrop"), ("Sunday", "Dina"),
    ("silver bell", "hall two"), ("Samir", "white lighting"), ("noon", "theater eight"),
    ("Iris", "depot three"), ("cotton label", "noon"), ("Demi", "bay one"),
    ("Monday", "Inez"), ("Hugo", "cotton strap"), ("dusk", "terminal seven"),
)

ROLE_GROUPS = (("user", "user"), ("assistant", "assistant"),
               ("user", "assistant"), ("assistant", "user"))


def generate(seed):
    rng = random.Random(seed)
    order = list(range(len(ROWS)))
    rng.shuffle(order)
    bank, labels = [], []
    for index, row in enumerate(order):
        domain, subject, neighbor, designation, *facts = ROWS[row]
        roles = ROLE_GROUPS[row % 4]
        missing = {0: 0, 7: 1, 14: 0, 21: 1}.get(row)
        history, refs = [], [None, None]

        def add(role, content):
            session = len(history)
            history.append({"capturedAt": f"2026-07-{session + 10:02d}T09:00:00Z",
                            "turns": [{"role": role, "content": content}]})
            return {"session": session, "turn": 0}

        add("user", f"{subject} and {neighbor} share the {designation} designation.")
        # Separate records share a designation and fact types, with different values.
        for k in range(2):
            question, sentence, value = facts[k]
            other_value = ALTERNATIVES[row][k]
            add("assistant", sentence.format(neighbor).replace(value, other_value))
        source_order = [0, 1]
        rng.shuffle(source_order)
        for k in source_order:
            question, sentence, value = facts[k]
            sentence = sentence.format(subject)
            if row % 3 == 1 and k == 0 and missing != k:
                old = ALTERNATIVES[row][k]
                add(roles[k], "Earlier draft: " + sentence.replace(value, old))
                sentence = f"Correction for {subject}: {sentence}"
            if missing == k:
                sentence = f"The record for {subject} does not answer this question: {question.format(subject)}"
            refs[k] = add(roles[k], sentence)
        ident = f"provenance-{seed}-{index:04d}"
        question = " ".join(f[0].format(subject) for f in facts)
        expected = None if missing is not None else " ".join(f[1].format(subject) for f in facts)
        bank.append({"id": ident, "category": "provenance_" + domain,
                     "question": question, "history": history, "expected": expected,
                     "required": refs})
        labels.append({"id": ident, "claims": [
            {"value": None if k == missing else facts[k][2], **refs[k]}
            for k in range(2)]})
    return bank, labels


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--seed", type=int, default=48291)
    parser.add_argument("--labels", type=Path, required=True)
    args = parser.parse_args()
    bank, labels = generate(args.seed)
    args.labels.write_text(json.dumps(labels, ensure_ascii=False) + "\n", encoding="utf-8")
    sys.stdout.buffer.write((json.dumps(bank, ensure_ascii=False) + "\n").encode("utf-8"))


if __name__ == "__main__":
    main()
