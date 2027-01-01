"""Athena score adapter. Score answer and evidence together on synthetic cases."""
import json
import sys
import time

from reader import answer


def normalize(value):
    return " ".join(value.split()).casefold() if isinstance(value, str) else None


def assess(prediction, expected, category, latency_ms):
    actual = prediction.get("answer")
    wanted = expected["answer"]
    if actual is not None and not isinstance(actual, str):
        raise ValueError("reader answer must be a string or null")
    if wanted is not None and not isinstance(wanted, str):
        raise ValueError("expected answer must be a string or null")
    if not isinstance(prediction.get("evidence"), list) or not all(
        isinstance(item, str) for item in prediction["evidence"]
    ):
        raise ValueError("reader evidence must be a list of IDs")
    actual_evidence = set(prediction.get("evidence", []))
    wanted_evidence = set(expected["evidence"])
    abstained = actual is None
    should_abstain = wanted is None
    semantic = normalize(actual) == normalize(wanted)
    evidence_complete = actual_evidence == wanted_evidence
    unsupported = (not abstained and not semantic) or bool(actual_evidence - wanted_evidence)
    incomplete = not abstained and bool(wanted_evidence - actual_evidence)
    false_abstain = abstained and not should_abstain
    correct = semantic and evidence_complete
    failure = ("none" if correct else "false_abstain" if false_abstain else
               "unsupported" if unsupported else "incomplete" if incomplete else "evidence")
    detail = {"category": category, "correct": correct, "failure": failure,
              "latency_ms": latency_ms, "semantic": semantic,
              "should_abstain": should_abstain, "abstained": abstained,
              "evidence_complete": evidence_complete, "unsupported": unsupported}
    return {"status": "ok", "score": float(correct),
            "guardrails": {"unsupported": int(unsupported), "incomplete": int(incomplete),
                           "false_abstain": int(false_abstain)}, "detail": detail}


def main():
    request = json.load(sys.stdin)
    if request["schema"] != "athena.score-request.v1":
        raise ValueError("unsupported request schema")
    with open(request["cases_file"], encoding="utf-8-sig") as stream:
        dataset = json.load(stream)
    if dataset["schema"] != "athena.cases.v1":
        raise ValueError("unsupported cases schema")
    matches = [case for case in dataset["cases"] if case["id"] == request["case_id"]]
    if len(matches) != 1:
        raise ValueError("case id must match exactly once")
    case = matches[0]
    inputs = case["input"]
    start = time.perf_counter()
    prediction = answer(inputs["question"], inputs["notes"], request["candidate"]["settings"])
    elapsed = (time.perf_counter() - start) * 1000
    print(json.dumps(assess(prediction, case["expected"], case["category"], elapsed)))


if __name__ == "__main__":
    main()
