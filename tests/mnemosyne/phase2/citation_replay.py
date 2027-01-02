"""Diagnostic only. Reconstruct development input, verify its hash, then test source grouping."""
from collections import Counter
import hashlib
import json
from pathlib import Path
import re
import sys

from evidence_tail import conflicts
from verb_reader import read_fallback


def recover(case, row):
    if case["id"] != row["id"]:
        raise ValueError("Case alignment mismatch")
    lines, owners = [], []
    for h, session in enumerate(case["history"]):
        for t, turn in enumerate(session["turns"]):
            for sentence in re.split(r"(?<=[.!?])\s+", turn["content"]):
                lines.append(dict(text=sentence, speaker=turn["role"], date=session["capturedAt"][:10]))
                owners.append((h, t))
    raw = json.dumps(dict(question=case["question"], lines=lines), ensure_ascii=False,
                     separators=(",", ":")).encode()
    if set(row["finalInputHashes"]) != {hashlib.sha256(raw).hexdigest()}:
        raise ValueError("Cannot reproduce all delivered inputs")
    return lines, owners


def grouped_veto(question, lines, owners, result):
    # Keep original citation indices. Expand only the cited line's immediately
    # following context within its source turn for the competing-value detector.
    expanded = [dict(line) for line in lines]
    for i in range(len(lines) - 1):
        if owners[i] == owners[i + 1]:
            expanded[i]["text"] += " " + lines[i + 1]["text"]
    return conflicts(question, expanded, result)


def replay(cases, control, treatment):
    effects = Counter()
    for case, row, candidate in zip(cases, control, treatment, strict=True):
        lines, owners = recover(case, row)
        if candidate["id"] != row["id"] or set(candidate["finalInputHashes"]) != set(row["finalInputHashes"]):
            raise ValueError("Unmatched treatment")
        q = case["question"]
        result = read_fallback("verblex", q, lines)
        bindings = result.get("bindings") or []
        observed = [b["text"] for b in bindings]
        if observed != [b["text"] for b in row["claimLinks"]] or bool(row["answer"]) != bool(result["answer"]):
            raise ValueError("Mismatch with frozen reader claims")
        # Each diagnostic case is a single delivered item. Check the original
        # writer proposal, including its ordered line indices, on every attempt.
        if len(case["history"]) != 1:
            raise ValueError("Expected one source item")
        payload = dict(question=q, lines=lines)
        proposal = [payload, [1] * len(lines), result["answer"], result["evidence"], False]
        digest = hashlib.sha256(json.dumps(proposal, ensure_ascii=False,
                                           separators=(",", ":")).encode()).hexdigest()
        if set(row["proposalHashes"]) != {digest} or row["invalid"]:
            raise ValueError("Original proposal mismatch")
        if row["answer"] != ("\n".join(observed) or None):
            raise ValueError("Recomposed text mismatch")
        spans = row["coveredRequired"]["spans"]
        for binding, link in zip(bindings, row["claimLinks"], strict=True):
            i, = binding["evidence"]
            passage, = link["passages"]
            quote = spans[passage - 1]["quote"]
            if quote != lines[i]["text"] or quote != binding["text"]:
                raise ValueError("Claim does not match the cited line")
        original = conflicts(q, lines, result)
        if candidate["answer"] != (None if original else row["answer"]):
            raise ValueError("Treatment did not reproduce")
        grouped = grouped_veto(q, lines, owners, result)
        effects.update(rows=1, answered=int(bool(result["answer"])), original_veto=int(original),
                       grouped_veto=int(grouped), added=int(grouped and not original),
                       lost=int(original and not grouped))
    return dict(effects)


if __name__ == "__main__":
    cases, control, treatment = [Path(arg) for arg in sys.argv[1:]]
    print(json.dumps(replay(json.loads(cases.read_bytes()),
                            map(json.loads, control.read_bytes().splitlines()),
                            map(json.loads, treatment.read_bytes().splitlines()))))
