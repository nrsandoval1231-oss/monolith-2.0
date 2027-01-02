"""Check clean replay against all original paired coordinates without exporting text."""
import hashlib
import json
from pathlib import Path
import sys

original, repaired, final, clean = map(Path, sys.argv[1:])
read = lambda path: json.loads(path.read_bytes())


def digest(values):
    return hashlib.sha256(json.dumps(values, separators=(",", ":")).encode()).hexdigest()


def controls(root):
    raw = (root / "all/results.jsonl").read_bytes()
    summary = read(root / "all/summary.json")
    assert hashlib.sha256(raw).hexdigest() == summary["rawResultsSha256"]
    records = [json.loads(line) for line in raw.splitlines()]
    rows = {(r["questionIndex"], r["config"]): r for r in records}
    assert len(rows) == len(records) == 1000
    return rows


prior = controls(original)
verified = controls(repaired)
for k, row in prior.items():
    if row["writes"]:
        assert row == verified[k], "A scored control was replaced"
for (_, name), row in verified.items():
    assert len(row["writes"]) == 1
    evidence = row["writes"][0]
    assert evidence["validated"]
    if name == "B":
        assert not evidence["unreportedOmissions"] and not evidence["unreportedClips"]
        assert evidence["bytes"] <= 43200
    citations = row["citations"]
    assert citations["invalidClaimReferences"] == 0 and citations["exact"] == citations["total"]

first = read(final / "protocol.json")
second = read(clean / "protocol.json")
for key in first:
    if key != "strategies":
        assert first[key] == second[key]
repeated = second["strategies"]
assert repeated and set(repeated) <= set(first["strategies"])
fingerprints, hashes = [], {name: [] for name in ["A", "B"] + repeated}
for i in range(500):
    a, b = (read(root / f"{i}.json") for root in (final, clean))
    assert a["i"] == b["i"] == i
    assert a["kind"] == b["kind"] == verified[i, "B"]["kind"]
    assert a["input"] == b["input"]
    fingerprints.append(a["input"])
    for name in hashes:
        left, right = [next(row for row in run["results"] if row["name"] == name)
                       for run in (a, b)]
        for key in ("sha256", "bytes", "intactMessages", "rankedMessages",
                    "representedMessages", "deliveredConversations"):
            assert left[key] == right[key], (i, name, key)
        hashes[name].append(left["sha256"])

boards = [read(root / "leaderboard.json") for root in (final, clean)]
for name in hashes:
    for board in boards:
        assert board["board"][name]["hash"] == digest(hashes[name])
    for group in (None, *boards[0]["categories"]):
        left, right = [(board if group is None else board["categories"][group])["board"][name]
                       for board in boards]
        for key in ("intact", "coverage", "retrievalMiss", "absent", "fragmented", "hash"):
            assert left[key] == right[key]

report = {
    "pairedQuestions": len(fingerprints),
    "inputSha256": digest(fingerprints),
    "orderedWriterHashes": {name: digest(value) for name, value in hashes.items()},
    "cleanReplay": repeated,
    "llmCalls": 0,
    "missingInitialTrace": {name: sum(not r["writes"] for (_, n), r in prior.items() if name == n)
                            for name in ["A", "B"]},
    "replacedScoredControls": 0,
    "invalidCitationReferences": 0,
    "controlCitations": {name: sum(r["citations"]["total"] for (_, n), r in verified.items() if name == n)
                         for name in ["A", "B"]},
    "unreportedClipsOrOmissionsBAndChallengers": 0,
    "rawControls": [read(p / "all/summary.json")["rawResultsSha256"] for p in (original, repaired)],
}
print(json.dumps(report, indent=2))
