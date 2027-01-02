"""Exposed synthetic development cases for two-source recall."""

import argparse
import json
import random
import sys
from pathlib import Path


# Domain, target, neighbor, and two (question, sentence, answer, old value) facts.
ROWS = (
    ("ceramics", "Linden kiln", "Maple kiln", ("Who fires Linden kiln?", "Mara fires Linden kiln.", "Mara", "Nell"), ("What fuel does Linden kiln use?", "Linden kiln uses propane.", "propane", "butane")),
    ("ceramics", "Ochre bowl", "Umber bowl", ("What glaze coats Ochre bowl?", "Ochre bowl has a celadon glaze.", "celadon glaze", "clear glaze"), ("Where is Ochre bowl displayed?", "Ochre bowl is displayed in alcove seven.", "alcove seven", "alcove two")),
    ("ceramics", "Pearl vase", "Coral vase", ("Who shaped Pearl vase?", "Davi shaped Pearl vase.", "Davi", "Rene"), ("When was Pearl vase fired?", "Pearl vase was fired on Tuesday.", "Tuesday", "Friday")),
    ("ceramics", "Slate tile", "Chalk tile", ("What pattern marks Slate tile?", "Slate tile bears a herringbone pattern.", "herringbone pattern", "diamond pattern"), ("Who inspected Slate tile?", "Amina inspected Slate tile.", "Amina", "Sonia")),
    ("marine", "Kestrel buoy", "Heron buoy", ("What color is Kestrel buoy?", "Kestrel buoy is orange.", "orange", "yellow"), ("Who checks Kestrel buoy?", "Hector checks Kestrel buoy.", "Hector", "Felix")),
    ("marine", "Mistral boat", "Zephyr boat", ("Where does Mistral boat dock?", "Mistral boat docks at North pier.", "North pier", "South pier"), ("What powers Mistral boat?", "Mistral boat uses a diesel engine.", "diesel engine", "electric engine")),
    ("marine", "Reef ferry", "Cove ferry", ("When does Reef ferry depart?", "Reef ferry departs at 07:45.", "07:45", "08:30"), ("Who pilots Reef ferry?", "Leila pilots Reef ferry.", "Leila", "Nadia")),
    ("marine", "Shoal tender", "Bank tender", ("What rope does Shoal tender carry?", "Shoal tender carries braided nylon rope.", "braided nylon rope", "hemp rope"), ("Where is Shoal tender serviced?", "Shoal tender is serviced at Dock Birch.", "Dock Birch", "Dock Pine")),
    ("music library", "Alto collection", "Tenor collection", ("Who curates Alto collection?", "Priya curates Alto collection.", "Priya", "Kira"), ("Where is Alto collection stored?", "Alto collection is stored in vault nine.", "vault nine", "vault six")),
    ("music library", "Bowed archive", "Plucked archive", ("What format does Bowed archive use?", "Bowed archive uses reel tape.", "reel tape", "disc media"), ("When does Bowed archive reopen?", "Bowed archive reopens in October.", "October", "November")),
    ("music library", "Coda catalog", "Prelude catalog", ("Who edits Coda catalog?", "Vera edits Coda catalog.", "Vera", "Faye"), ("What color marks Coda catalog?", "Coda catalog is marked in teal.", "teal", "pink")),
    ("music library", "Echo index", "Chord index", ("What language is Echo index in?", "Echo index is in Finnish.", "Finnish", "Swedish"), ("Where is Echo index filed?", "Echo index is filed in drawer twelve.", "drawer twelve", "drawer eight")),
    ("civic gardens", "Hazel lawn", "Rowan lawn", ("Who mows Hazel lawn?", "Otis mows Hazel lawn.", "Otis", "Ivan"), ("When is Hazel lawn watered?", "Hazel lawn is watered at sunrise.", "sunrise", "dusk")),
    ("civic gardens", "Ivy arbor", "Fern arbor", ("What wood frames Ivy arbor?", "Ivy arbor is framed in cedar.", "cedar", "oak"), ("Where is Ivy arbor located?", "Ivy arbor stands beside East pond.", "East pond", "West pond")),
    ("civic gardens", "Junco garden", "Finch garden", ("Who maps Junco garden?", "Rosa maps Junco garden.", "Rosa", "Inez"), ("What soil covers Junco garden?", "Junco garden has sandy loam.", "sandy loam", "silt loam")),
    ("civic gardens", "Knot bed", "Spiral bed", ("What herb grows in Knot bed?", "Knot bed grows savory.", "savory", "thyme"), ("When is Knot bed trimmed?", "Knot bed is trimmed on Wednesday.", "Wednesday", "Saturday")),
    ("printing", "Larch press", "Willow press", ("Who operates Larch press?", "Enzo operates Larch press.", "Enzo", "Theo"), ("What ink does Larch press use?", "Larch press uses indigo ink.", "indigo ink", "black ink")),
    ("printing", "Mica proof", "Quartz proof", ("Where is Mica proof kept?", "Mica proof is kept in cabinet fourteen.", "cabinet fourteen", "cabinet three"), ("Who signed Mica proof?", "Greta signed Mica proof.", "Greta", "Karin")),
    ("printing", "Nimbus sheet", "Cirrus sheet", ("What stock is Nimbus sheet printed on?", "Nimbus sheet is printed on vellum stock.", "vellum stock", "linen stock"), ("When was Nimbus sheet printed?", "Nimbus sheet was printed on Sunday.", "Sunday", "Monday")),
    ("printing", "Opal booklet", "Jasper booklet", ("What fold does Opal booklet use?", "Opal booklet uses a gatefold.", "gatefold", "z-fold"), ("Who proofread Opal booklet?", "Elise proofread Opal booklet.", "Elise", "Paula")),
    ("rail museum", "Plover carriage", "Swift carriage", ("Who restored Plover carriage?", "Anton restored Plover carriage.", "Anton", "Bruno"), ("Where is Plover carriage parked?", "Plover carriage is parked in shed ten.", "shed ten", "shed four")),
    ("rail museum", "Quartz wagon", "Granite wagon", ("What paint covers Quartz wagon?", "Quartz wagon has maroon paint.", "maroon paint", "green paint"), ("When was Quartz wagon weighed?", "Quartz wagon was weighed in April.", "April", "June")),
    ("rail museum", "Rook engine", "Crow engine", ("Who inspects Rook engine?", "Della inspects Rook engine.", "Della", "Nina"), ("What gauge does Rook engine use?", "Rook engine uses narrow gauge.", "narrow gauge", "standard gauge")),
    ("rail museum", "Sable caboose", "Raven caboose", ("Where is Sable caboose exhibited?", "Sable caboose is exhibited on track six.", "track six", "track two"), ("Who cleaned Sable caboose?", "Basil cleaned Sable caboose.", "Basil", "Ewan")),
)


def generate(seed):
    rng = random.Random(seed)
    order = list(range(len(ROWS)))
    rng.shuffle(order)
    bank, labels = [], []
    for index, row_index in enumerate(order):
        domain, entity, neighbor, *facts = ROWS[row_index]
        missing = row_index % 6 == 5
        corrected = row_index % 4 == 1 and not missing
        missing_index = (row_index // 6) % 2
        question_order = [0, 1]
        session_order = [0, 1]
        rng.shuffle(question_order)
        rng.shuffle(session_order)
        history, refs, sentences = [], [None, None], [None, None]
        for session, k in enumerate(session_order):
            question, sentence, value, old = facts[k]
            role = "user" if (row_index + session) % 2 else "assistant"
            turns = [
                {"role": "user", "content": f"The {neighbor} entry is on a separate {domain} list."},
                {"role": "assistant", "content": sentence.replace(entity, neighbor).replace(value, old)},
            ]
            if corrected and k == 0:
                turns.append({"role": role, "content": sentence.replace(value, old)})
                turns.append({"role": "user", "content": f"Please correct the earlier {entity} detail."})
            if missing and k == missing_index:
                sentence = f"The {entity} record does not specify the answer to this question: {question}"
            turns.append({"role": role, "content": sentence})
            refs[k] = {"session": session, "turn": len(turns) - 1}
            sentences[k] = sentence
            turns.append({"role": "assistant", "content": f"I will file the {entity} update separately."})
            history.append({"capturedAt": f"2026-09-{session + 10:02d}T09:00:00Z", "turns": turns})
        ident = f"span-{seed}-{index:04d}"
        question = " ".join(facts[k][0] for k in question_order)
        if rng.randrange(2):
            question = "I need two details. " + question
        bank.append({"id": ident, "category": "multi_claim_" + domain,
                     "question": question,
                     "history": history,
                     "expected": None if missing else " ".join(sentences[k] for k in question_order),
                     "required": [refs[k] for k in question_order]})
        labels.append({"id": ident, "claims": [
            {"value": None if missing and k == missing_index else facts[k][2], **refs[k]}
            for k in question_order]})
    return bank, labels


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--seed", type=int, default=89419)
    parser.add_argument("--labels", type=Path, required=True)
    args = parser.parse_args()
    bank, labels = generate(args.seed)
    args.labels.write_text(json.dumps(labels, ensure_ascii=False) + "\n", encoding="utf-8")
    sys.stdout.buffer.write((json.dumps(bank, ensure_ascii=False) + "\n").encode("utf-8"))


if __name__ == "__main__":
    main()
