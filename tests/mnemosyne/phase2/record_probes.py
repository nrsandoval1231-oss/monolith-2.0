"""Synthetic paired probes for date precision, event roles and attribution."""


def cases():
    rows = []

    def add(name, question, texts, expected=()):
        rows.append({
            "name": name, "question": question,
            "lines": [{"text": text, "speaker": "Recorder", "date": "2025-01-15"}
                      for text in texts],
            "valid": bool(expected), "expected": list(expected),
        })

    q = "On what day did Cedar launch?"
    add("day_complete", q, ["Cedar launched on May 13, 2024."], [0])
    add("day_missing", q, ["Cedar launched in May 2024."])

    q = "In what year did Birch open?"
    add("year_complete", q, ["Birch opened on June 14, 2023."], [0])
    add("year_missing", q, ["Birch opened on June 14."])

    q = "On what day did Maple approve the plan?"
    add("approval_day", q, ["Maple approved the plan on April 8, 2024."], [0])
    add("approval_day_missing", q, ["Maple approved the plan in April 2024.",
                                     "Maple published the plan on April 8, 2024."])

    q = "When did Cedar finish the project?"
    add("finish_event", q, ["Cedar finished the project on July 6, 2024."], [0])
    add("start_not_finish", q, ["Cedar started the project on July 6, 2024."])

    q = "What launch date did Mira report for Cedar?"
    add("named_reporter", q, ["Mira reported that Cedar launched on May 13, 2024."], [0])
    add("other_reporter", q, ["Nora reported that Cedar launched on May 13, 2024."])

    q = "When did Mira report Cedar's launch?"
    add("report_date", q, ["Mira reported on May 16, 2024, that Cedar had launched."], [0])
    add("launch_not_report_date", q, ["Cedar launched on May 16, 2024."])

    q = "When did Birch launch?"
    add("confirmed_launch", q, ["Birch launched on May 13, 2024, as confirmed by the team."], [0])
    add("unconfirmed_launch", q, ["An unconfirmed report placed the launch of Birch on May 13, 2024."])

    q = "On what day did Maple receive approval?"
    add("approval_event_date", q, ["Maple received approval on September 9, 2024."], [0])
    add("reporting_not_event_date", q, ["The September 9, 2024, report stated that Maple had received approval."])
    return rows
