"""Conservative source proof selection for the local reader.

The reader proposes an answer and citations. This pass links attributable
passages and preserves qualifications needed to interpret the proposal.
"""
from collections import deque
import re

from local_llm import infer

STOP = set("""the and for are did were how when where why who with was this that their from
have had will what which now about only into once they them she him has our before after
you would your its his her some been then than also these those does were could should
might may not but because if unless currently correction corrected revised instead
changed wrong said says told new old still just there here an to is in on at of by it as
or be a i me my we us he she so no do am from out""".split())
CUE = re.compile(r"\b(?:if|unless|only after|provided|because|due to|therefore|as a result|correction|corrected|revised|instead|wrong|moved|changed|replaced|no longer|rather than|not)\b", re.I)
ANAPHOR = re.compile(r"^(?:it|he|she|they|that|this|these|those|because|therefore|otherwise|then)\b", re.I)
DEPENDENT = re.compile(r"^(?:it|he|she|they|that|this|these|those|because|therefore|however|instead|correction|otherwise|then|if|unless|only after)\b", re.I)
REVISION = re.compile(r"\b(?:correction|corrected|revised|instead|wrong|moved|changed|replaced|no longer)\b", re.I)
QUAL = re.compile(r"\b(?:if|unless|only after|provided|because|due to|therefore|as a result)\b", re.I)
HEADER = re.compile(r"(?:ChatGPT · Imported chat|thanks|okay|understood|got it|I see|thanks for the update)[.!]?", re.I)


def words(text):
    return set(re.findall(r"[a-z0-9]+", text.casefold())) - STOP


def same_turn(a, b):
    return a["speaker"] == b["speaker"] and a["date"] == b["date"]


def proofreader(question, lines):
    kept = [i for i, line in enumerate(lines) if not HEADER.fullmatch(line["text"].strip())]
    if not kept:
        return {"answer": None, "evidence": [], "tokens": 0}
    out = infer(question, [lines[i] for i in kept])
    if out.get("invalid") or out["answer"] is None:
        return out
    raw = out["evidence"]
    if not raw or any(type(i) is not int or not 0 <= i < len(kept) for i in raw):
        raise ValueError("Invalid proof citation")
    cited = {kept[i] for i in raw}
    q, a = words(question), words(out["answer"])
    vocabulary = [words(line["text"]) for line in lines]

    def linked(i, j):
        shared = vocabulary[i] & vocabulary[j]
        # First-person statements have meaning only within the speaker's turn.
        if lines[i]["speaker"] != lines[j]["speaker"]:
            first = re.compile(r"\b(?:I|me|my|mine|we|our|us)\b", re.I)
            if first.search(lines[i]["text"]) or first.search(lines[j]["text"]):
                shared = {w for w in shared if w not in {"user", "assistant"}}
                if len(shared) < 2:
                    return False
        # Single common words rarely establish a relation. A named entity or
        # numeric/date value can establish an explicit cross-passage join.
        named = {w.casefold() for w in re.findall(r"\b[A-Z][a-z]+\b", lines[i]["text"])}
        named &= {w.casefold() for w in re.findall(r"\b[A-Z][a-z]+\b", lines[j]["text"])}
        named -= STOP
        return len(shared) >= 2 or bool(shared & named) or any(w.isdigit() for w in shared)

    # Find a shortest path inside the reader's citations. If the endpoints
    # cannot be established lexically, retain the reader's complete proof.
    starts = [i for i in sorted(cited) if vocabulary[i] & q]
    ends = {i for i in cited if vocabulary[i] & a}
    queue = deque([[i] for i in starts])
    seen = set(starts)
    path = None
    while queue:
        p = queue.popleft()
        if p[-1] in ends:
            path = p
            break
        for j in sorted(cited - seen):
            if linked(p[-1], j):
                seen.add(j)
                queue.append(p + [j])
    selected = set(path) if path else set(cited)
    # Calculation, speaker and boolean answers need the whole proposed proof.
    if out["answer"].casefold() in {"yes", "no", "user", "assistant"} or re.search(
        r"\b(?:how many|how much|difference|total|days|elapsed|earlier|later|remaining|combined)\b",
        question, re.I
    ):
        selected = set(cited)
    # Preserve qualifications connected to the selected proof. Never add
    # unrelated cues solely because they occur in the same conversation.
    for i in sorted(cited - selected):
        if CUE.search(lines[i]["text"]) and any(linked(i, j) for j in selected):
            selected.add(i)

    # Recover explicit split qualifications and antecedents in the same turn.
    # Only inspect immediate original neighbors, and require a linguistic cue.
    for i in list(selected):
        for j in (i - 1, i + 1):
            if j not in kept or j in selected or not same_turn(lines[i], lines[j]):
                continue
            text = lines[j]["text"].strip()
            current = lines[i]["text"].strip()
            if j < i and DEPENDENT.search(current) and (linked(i, j) or bool(vocabulary[j] & (q | a))):
                selected.add(j)
            elif j > i and (DEPENDENT.search(text) or QUAL.search(text) or REVISION.search(text)) and linked(i, j):
                if len(vocabulary[i] & vocabulary[j]) >= 2 or ANAPHOR.search(text):
                    selected.add(j)

    # Check explicit revisions and conditions the reader may have omitted.
    # Require a strong textual link to the selected proof. An explicit
    # contradictory revision without the proposed answer invalidates it.
    for j, line in enumerate(lines):
        if j not in kept:
            continue
        text = line["text"]
        if not (REVISION.search(text) or QUAL.search(text)):
            continue
        related = [i for i in selected if i != j and linked(i, j) and (
            len(vocabulary[i] & vocabulary[j]) >= 2
            or bool((vocabulary[i] & vocabulary[j]) & a)
            or (same_turn(lines[i], line) and bool(ANAPHOR.search(text.strip())))
        )]
        if not related:
            continue
        if REVISION.search(text) and any((str(line["date"]), j) > (str(lines[i]["date"]), i) for i in related):
            denied = bool(out["answer"] and re.search(
                r"\b(?:not|no longer|wrong|replaced)\s+" + re.escape(out["answer"]) + r"\b", text, re.I))
            if denied or (a and not (a & vocabulary[j]) and re.search(
                r"\b(?:wrong|instead|replaced|no longer|correction|corrected|revised|changed)\b", text, re.I
            )):
                return {"answer": None, "evidence": [], "tokens": out["tokens"]}
        selected.add(j)

    out = dict(out)
    out["evidence"] = sorted(selected)
    return out
