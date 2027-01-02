"""Independent synthetic film-archive transfer development cohort.

The authored cases use no personal or sealed evaluation material. Each reference
points to a source turn in the emitted conversation, using zero-based indices.
"""
import argparse
import json
import random
from datetime import datetime, timedelta, timezone

from bank import KINDS


def assistant(text):
    return ("assistant", text)


def authored():
    cases = []

    def add(kind, question, answer, refs, *utterances):
        cases.append((kind, question, answer, refs, utterances))

    add("assignment", "Who is handling the sound restoration of Blue Orchard?", "Nell", [1],
        "The sound for Amber Harbor is with Cyrus.",
        "Nell has the sound restoration job on Blue Orchard.",
        "I still need to check the picture work on Blue Orchard.")
    add("assignment", "Whose desk has the subtitles for Glass Harbor?", "Idris", [0],
        "The Glass Harbor subtitles are on Idris's desk now.",
        "Sabine has the captions for Silver Rain.")
    add("assignment", "Who is responsible for cataloguing Copper Moon?", "Ruth", [1],
        "Hector is cataloguing Silver Rain.",
        "Cataloguing Copper Moon falls to Ruth.")

    add("correction", "Who owns the color pass on Paper City at this point?", "Omar", [0, 2],
        "I gave the Paper City color pass to Vera.",
        "The color pass on Copper Moon went to Niko.",
        "That Paper City handoff changed. Omar has the color pass now; Vera was taken off.")
    add("correction", "Who is doing the final cleanup on Winter Rail?", "Esme", [0, 1],
        "Winter Rail cleanup was assigned to Bruno.",
        "Please amend the assignment. Esme is doing the final cleanup on Winter Rail instead of Bruno.")
    add("correction", "Who currently has the narration edit for Red Passage?", "Felix", [0, 2],
        "Anya has the narration edit for Red Passage.",
        "The narration edit for Blue Orchard is with Marta.",
        "I spoke too soon about Red Passage. Felix has that edit now, replacing Anya.")

    add("attribution", "Who supplied the news that Copper Moon had been transferred to Vault B?", "Hugo", [1],
        "Dara wondered aloud whether Copper Moon might go to Vault C.",
        "Hugo sent the update confirming Copper Moon had been transferred to Vault B.")
    add("attribution", "Who broke the news about Glass Harbor moving to Vault D?", "Lina", [0],
        "Lina was the one who told me Glass Harbor had moved to Vault D.",
        "Quentin only asked if Silver Rain might move to Vault D.")
    add("attribution", "Who did the report about Blue Orchard being rescanned come from?", "Farah", [1],
        "Pietro asked if Paper City needed a rescan.",
        assistant("Farah sent the report confirming the Blue Orchard rescan."))

    add("quantity", "How many frames did the two Red Passage scans yield in all?", "64", [0, 2],
        "The first Red Passage scan yielded 28 frames.",
        "The Amber Harbor scan yielded 51 frames.",
        "The second Red Passage scan yielded another 36 frames.")
    add("quantity", "What was the combined reel count for the two Glass Harbor batches?", "47", [1, 2],
        "Silver Rain came in as 58 reels.",
        "The first Glass Harbor batch contained 19 reels.",
        "The later Glass Harbor batch contained 28 reels.")
    add("quantity", "How many cards did the Copper Moon cataloguing run cover altogether?", "53", [0, 2],
        "We catalogued 31 Copper Moon cards in the first pass.",
        "The Paper City pass covered 61 cards.",
        "The second Copper Moon pass covered 22 more cards.")

    add("difference", "How much larger is the frame count for Winter Rail than Red Passage?", "17", [0, 2],
        "Winter Rail has 86 frames in its scan.",
        "Paper City has 26 frames in this scan.",
        "Red Passage has 69 frames in its scan.")
    add("difference", "What is the difference in reel counts between Glass Harbor and Blue Orchard?", "12", [0, 1],
        "Glass Harbor came in at 35 reels.",
        "Blue Orchard came in at 23 reels.",
        "Copper Moon came in at 16 reels.")
    add("difference", "By how many cards does Amber Harbor exceed Copper Moon?", "21", [1, 2],
        "Red Passage has 16 catalog cards.",
        "Amber Harbor has 74 catalog cards.",
        "Copper Moon has 53 catalog cards.")

    add("elapsed", "How many days separated the Winter Rail intake and its first inspection?", "11", [0, 2],
        "The first Winter Rail inspection happened on 2023-05-19.",
        "Paper City arrived on 2023-05-12.",
        "Winter Rail came into the archive on 2023-05-08.")
    add("elapsed", "What was the elapsed time in days from Glass Harbor's scan to its sign-off?", "6", [0, 1],
        "We scanned Glass Harbor on 2024-02-26.",
        "Glass Harbor received sign-off on 2024-03-03.",
        "Silver Rain was signed off on 2024-03-01.")
    add("elapsed", "How many days passed between the Copper Moon intake and its cataloguing?", "14", [0, 2],
        "Copper Moon arrived on 2023-11-04.",
        "Blue Orchard was catalogued on 2023-11-18.",
        "Copper Moon was catalogued on 2023-11-18.")

    add("conditional", "Whose clearance is a prerequisite to releasing Paper City?", "Mina", [1],
        "Rafi cleared the release of Silver Rain.",
        "Paper City cannot be released until Mina clears it.",
        "Mina has not sent a release decision yet.")
    add("conditional", "Who must clear the Glass Harbor scan before it can be published?", "Dmitri", [0],
        "Publication of the Glass Harbor scan is contingent on Dmitri's clearance.",
        "Ingrid cleared the Amber Harbor scan.")
    add("conditional", "Whose authorization is needed before the Copper Moon transfer?", "Selma", [1],
        "Eli authorized the Winter Rail transfer.",
        "The Copper Moon transfer must wait for Selma to authorize it.")

    add("chain", "Which vault holds the film whose sound is being restored by Nell?", "Vault F", [0, 2],
        "Nell is restoring the sound of Blue Orchard.",
        "Cyrus has the Amber Harbor sound.",
        "Blue Orchard is stored in Vault F.")
    add("chain", "Where is the reel that Idris catalogued stored?", "Vault A", [0, 1],
        "Idris catalogued the Glass Harbor reel.",
        "The Glass Harbor reel is in Vault A.",
        "Sabine catalogued the Copper Moon reel in Vault C.")
    add("chain", "Which film is on the reels inspected by Ruth?", "Winter Rail", [0, 2],
        "Ruth inspected the reels from the north intake.",
        "Hector inspected the south intake.",
        "The north intake reels belong to Winter Rail.")

    add("sequence", "Which arrived earlier, Paper City or Red Passage?", "Red Passage", [0, 2],
        "Paper City arrived on 2024-06-16.",
        "Copper Moon arrived on 2024-06-10.",
        "Red Passage arrived on 2024-06-11.")
    add("sequence", "Of Glass Harbor and Blue Orchard, which was scanned first?", "Glass Harbor", [0, 1],
        "Glass Harbor was scanned on 2023-09-03.",
        "Blue Orchard was scanned on 2023-09-07.",
        "Silver Rain was scanned on 2023-08-30.")
    add("sequence", "Which got sign-off first, Copper Moon or Winter Rail?", "Winter Rail", [0, 2],
        "Copper Moon got sign-off on 2024-01-22.",
        "Paper City got sign-off on 2024-01-17.",
        "Winter Rail got sign-off on 2024-01-19.")

    add("ambiguity", "Which of the two Glass Harbor scans did Lina inspect?", None, [0, 1],
        "Glass Harbor had a morning scan and an evening scan.",
        "Lina inspected one Glass Harbor scan. I never caught which one.",
        "Hugo inspected the morning scan of Copper Moon.")
    add("ambiguity", "Did Felix catalogue the first or second Red Passage reel?", None, [0, 1],
        "There are two Red Passage reels, first and second.",
        "Felix catalogued one of them, but the reel number was not recorded.",
        "Omar catalogued the second Copper Moon reel.")
    add("ambiguity", "Which vault did Amber Harbor end up in, C or E?", None, [0, 1],
        "The transfer sheet lists either Vault C or Vault E for Amber Harbor.",
        "The transfer was completed, but nobody recorded which of those vaults received it.",
        "Paper City went to Vault A.")

    add("missing", "Who paid for the Blue Orchard rescan?", None, [0],
        "Nell requested the Blue Orchard rescan.",
        "Cyrus paid for the Amber Harbor rescan.")
    add("missing", "What was the cost of restoring Glass Harbor?", None, [0],
        "Glass Harbor took twelve days to restore.",
        "The Copper Moon restoration cost 900 credits.")
    add("missing", "Which vault holds Paper City today?", None, [0],
        "Paper City was inspected in Vault B last week.",
        "Red Passage is stored in Vault D.")

    add("scope", "Who may collect the Copper Moon negatives?", "Asha", [0],
        "Only Asha is cleared to collect the Copper Moon negatives.",
        "Dario is cleared to collect the Paper City negatives.")
    add("scope", "Who has permission to move the Glass Harbor reels?", "Milan", [1],
        "Talia may move the Blue Orchard reels.",
        "Milan has permission to move the Glass Harbor reels.")
    add("scope", "Who can sign the transfer receipt for Winter Rail?", "Yara", [0],
        "Yara alone may sign the Winter Rail transfer receipt.",
        "Pavel may sign the Silver Rain transfer receipt.")

    add("inventory", "How many Copper Moon reels were left after the checkout?", "24", [0, 2],
        "There were 39 Copper Moon reels on the shelf.",
        "We checked out 19 Silver Rain reels.",
        "We checked out 15 Copper Moon reels.")
    add("inventory", "How many Glass Harbor cards remained after the removal?", "32", [0, 1],
        "The Glass Harbor box held 50 cards.",
        "We removed 18 cards from the Glass Harbor box.",
        "The Paper City box held 27 cards.")
    add("inventory", "What was left of the Red Passage frames after the discard?", "41", [1, 2],
        "Winter Rail had 35 frames left.",
        "Red Passage had 67 frames before the discard.",
        "We discarded 26 Red Passage frames.")

    add("reservation", "Where is Blue Orchard stored now?", "Vault E", [0, 1],
        "Blue Orchard was stored in Vault B.",
        "We moved Blue Orchard from Vault B to Vault E.",
        "Amber Harbor remains in Vault C.")
    add("reservation", "Which vault currently holds Glass Harbor?", "Vault D", [0, 2],
        "Glass Harbor went into Vault A at intake.",
        "Copper Moon went into Vault K.",
        "Glass Harbor has since moved to Vault D.")
    add("reservation", "Where did Paper City end up being stored?", "Vault H", [0, 1],
        "The initial location for Paper City was Vault F.",
        "The location was changed and Paper City was placed in Vault H instead.",
        "Winter Rail is in Vault F.")

    add("speaker", "Which of us proposed rescanning Glass Harbor?", "assistant", [0],
        assistant("I suggest rescanning Glass Harbor."),
        "For Copper Moon, I'd keep the existing scan.")
    add("speaker", "Was it you or me who suggested shelving Blue Orchard in Vault C?", "user", [0],
        "Let's shelve Blue Orchard in Vault C.",
        assistant("For Red Passage, I suggest Vault A."))
    add("speaker", "Who first suggested a second inspection of Winter Rail, you or I?", "assistant", [0],
        assistant("A second inspection of Winter Rail would be my recommendation."),
        "I recommend a fresh scan of Amber Harbor.")

    add("approval", "Who actually signed off the Red Passage transfer?", "Jules", [1],
        "Nora was asked to sign off the Red Passage transfer.",
        "Jules gave the final sign-off on the Red Passage transfer.",
        "Edda signed off the Copper Moon transfer.")
    add("approval", "Who gave final approval for the Blue Orchard rescan?", "Ari", [1],
        "Bea was asked for approval of the Blue Orchard rescan.",
        "Ari approved the Blue Orchard rescan in the end.",
        "Inez approved the Glass Harbor rescan.")
    add("approval", "Whose sign-off did the Paper City release receive?", "Dalia", [2],
        "Milo was nominated to approve the Paper City release.",
        "Tara approved the Winter Rail release.",
        "Dalia signed off the Paper City release.")

    add("updated_chain", "Where is the film whose sound Nell restored stored now?", "Vault G", [0, 2, 3],
        "Nell restored the sound of Blue Orchard.",
        "Blue Orchard was originally in Vault B.",
        "Amber Harbor moved to Vault A.",
        "Blue Orchard has since been moved to Vault G.")
    add("updated_chain", "Which vault now holds the reel catalogued by Idris?", "Vault D", [0, 2],
        "Idris catalogued the Glass Harbor reel.",
        "Copper Moon is in Vault F.",
        "The Glass Harbor reel was transferred from Vault C to Vault D.")
    add("updated_chain", "Where should I find the film whose cleanup Ruth did?", "Vault E", [0, 1],
        "Ruth did the cleanup on Winter Rail.",
        "Winter Rail was moved from Vault A to Vault E.",
        "Hector cleaned up Paper City in Vault A.")
    return cases


def generate(seed=123, count=51):
    cases = authored()
    if count < 0 or count > len(cases):
        raise ValueError("count must be between 0 and 51")
    rng = random.Random(seed)
    # Shuffle within each category, then shuffle rounds to keep smaller samples balanced.
    groups = {kind: [] for kind in KINDS}
    for case in cases:
        groups[case[0]].append(case)
    for group in groups.values():
        rng.shuffle(group)
    ordered = []
    for i in range(3):
        batch = [groups[kind][i] for kind in KINDS]
        rng.shuffle(batch)
        ordered.extend(batch)
    result = []
    for index, (kind, question, answer, refs, utterances) in enumerate(ordered[:count]):
        start = datetime(2025, 1, 1, 12, tzinfo=timezone.utc) + timedelta(days=rng.randrange(180))
        history = []
        for j, utterance in enumerate(utterances):
            role, content = utterance if isinstance(utterance, tuple) else ("user", utterance)
            other_role = "assistant" if role == "user" else "user"
            stamp = start + timedelta(days=j)
            history.append({
                "capturedAt": stamp.isoformat(timespec="milliseconds").replace("+00:00", "Z"),
                "turns": [{"role": role, "content": content},
                          {"role": other_role, "content": "Understood."}],
            })
        result.append({"id": f"transfer-{index:04d}", "category": kind,
                       "question": question, "history": history, "expected": answer,
                       "required": [{"session": j, "turn": 0} for j in refs]})
    return result


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--seed", type=int, default=123)
    parser.add_argument("--count", type=int, default=51)
    args = parser.parse_args()
    try:
        cases = generate(args.seed, args.count)
    except ValueError as exc:
        parser.error(str(exc))
    print(json.dumps(cases, ensure_ascii=False))


if __name__ == "__main__":
    main()
