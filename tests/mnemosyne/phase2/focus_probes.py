"""Synthetic paired focus probes, independent of any reader implementation."""


def cases():
    rows = []

    def add(name, question, texts, expected=()):
        rows.append({
            "name": name, "question": question,
            "lines": [{"text": text, "speaker": "Recorder", "date": "2025-01-15"}
                      for text in texts],
            "valid": bool(expected), "expected": list(expected),
        })

    q = "How many staff did Cedar hire?"
    add("forecast_occurred", q, ["Cedar hired 42 staff."], [0])
    add("forecast_only", q, ["Cedar forecast hiring 42 staff."])

    q = "What was Cedar's actual budget?"
    add("actual_budget", q, ["Cedar's actual budget was 42."], [0])
    add("reported_estimate", q, ["Cedar's reported budget estimate was 42."])

    q = "What was Cedar's budget?"
    add("same_day_active", q, ["Cedar's budget was 42."], [0])
    add("same_day_retracted", q, ["Cedar's budget was 42.", "Cedar's budget claim was retracted."])

    q = "Who appointed Cedar?"
    add("direction_forward", q, ["Birch appointed Cedar."], [0])
    add("direction_reverse", q, ["Cedar appointed Birch."])

    q = "When did Cedar launch?"
    add("past_occurrence", q, ["Cedar launched on May 13, 2024."], [0])
    add("future_occurrence", q, ["Cedar will launch on May 13, 2025."])

    q = "What was Cedar's budget after the grant decision?"
    add("conditional_resolved", q, ["After the grant decision, Cedar's budget was 42."], [0])
    add("conditional_unresolved", q, ["If the grant clears, Cedar's budget will be 42."])

    q = "What was Cedar's budget?"
    add("unrelated_note_present", q, ["Cedar's budget was 42.", "Birch's budget was 80."], [0])
    add("unrelated_note_only", q, ["Birch's budget was 80."])

    q = "When was Cedar scheduled to launch?"
    add("real_scheduling", q, ["Cedar was scheduled to launch on May 13, 2025."], [0])
    add("hypothetical_scheduling", q, ["Cedar might be scheduled to launch on May 13, 2025."])
    return rows
