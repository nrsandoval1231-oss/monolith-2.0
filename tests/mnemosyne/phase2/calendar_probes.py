"""Synthetic calendar-role component probes. No evaluation data is loaded.

The expected indices identify complete extractive claims, not answer strings.
Dates on lines are recording dates and are distinct from dates in the text.
"""


def cases():
    rows = []

    def add(name, question, texts, expected=()):
        lines = [{"text": text, "speaker": "Recorder", "date": "2025-01-15"}
                 for text in texts]
        rows.append({"name": name, "question": question, "lines": lines,
                     "valid": bool(expected), "expected": list(expected)})

    add("mixed_format_scope", "What was Cedar's budget on May 13, 2024?",
        ["Cedar's budget on 13 May 2024 was 42.",
         "Cedar's budget on 2024-05-31 was 51."], [0])
    add("iso_to_written", "What was Birch's capacity on 2024-06-14?",
        ["Birch's capacity on June 14, 2024 was 80."], [0])
    add("day_month_distinct", "What was Maple's budget on 2024-05-13?",
        ["Maple's budget on 13 May 2024 was 19.",
         "Maple's budget on 5 December 2024 was 27."], [0])
    add("leap_valid", "When did Cedar launch?",
        ["Cedar launched on February 29, 2024."], [0])
    add("leap_invalid", "When did Cedar launch?",
        ["Cedar launched on February 29, 2023."])
    add("invalid_day", "When did Birch launch?",
        ["Birch launched on April 31, 2024."])
    add("ambiguous_numeric", "What was Cedar's budget on March 4, 2024?",
        ["Cedar's budget on 03/04/2024 was 42."])
    add("wrong_day_month", "What was Cedar's budget on May 6, 2024?",
        ["Cedar's budget on June 5, 2024 was 42."])
    add("recording_not_event", "When did Cedar launch?",
        ["Cedar launched." ])
    add("different_event_roles", "When did Cedar launch?",
        ["Cedar's report was recorded on May 13, 2024.",
         "Cedar launched on 14 May 2024."], [1])
    add("qualified_exact_scope", "What was Cedar's budget after May 13, 2024?",
        ["After May 13, 2024, Cedar's budget was 42."], [0])
    add("qualifier_not_exact_date", "What was Cedar's budget on May 13, 2024?",
        ["Cedar's budget after May 13, 2024 was 42."])
    add("before_after_distinct", "What was Birch's budget before June 14, 2024?",
        ["Before June 14, 2024, Birch's budget was 31.",
         "After June 14, 2024, Birch's budget was 50."], [0])
    add("same_scope_conflict", "What was Cedar's budget on May 13, 2024?",
        ["Cedar's budget on May 13, 2024 was 42.",
         "Cedar's budget on 13 May 2024 was 43."])
    add("leading_conditional", "What was Cedar's budget on May 13, 2024?",
        ["If the grant cleared, Cedar's budget on May 13, 2024 was 42."])
    add("conditional_date", "When did Cedar launch?",
        ["Cedar launched on May 13, 2024. This claim was conditional."])
    add("wrong_subject", "What was Cedar's budget on May 13, 2024?",
        ["Birch's budget on May 13, 2024 was 42."])
    add("direction", "Whom did Cedar appoint on May 13, 2024?",
        ["Cedar appointed Birch on May 13, 2024.",
         "Maple appointed Cedar on May 13, 2024."], [0])
    add("reversed_direction", "Whom did Cedar appoint on May 13, 2024?",
        ["Birch appointed Cedar on May 13, 2024."])
    add("quantity_date", "How many staff did Cedar hire in 2024?",
        ["Cedar hired 42 staff in 2024.", "Cedar hired 51 staff in 2025."], [0])
    add("date_not_quantity", "How many staff did Cedar hire in 2024?",
        ["Cedar hired staff in 2024."])
    add("quantity_wrong_scope", "How many staff did Cedar hire in 2024?",
        ["Cedar hired 42 staff in 2025."])
    add("negated_quantity", "How many staff did Cedar hire in 2024?",
        ["Cedar did not hire 42 staff in 2024."])
    return rows
