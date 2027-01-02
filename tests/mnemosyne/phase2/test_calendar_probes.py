from calendar_probes import cases


def test_probe_manifest_is_deterministic_and_well_formed():
    rows = cases()
    assert rows == cases()
    assert len({r["name"] for r in rows}) == len(rows)
    assert any(r["valid"] for r in rows) and any(not r["valid"] for r in rows)
    for row in rows:
        assert row["question"] and row["lines"]
        assert row["valid"] == bool(row["expected"])
        assert len(set(row["expected"])) == len(row["expected"])
        assert all(type(i) is int and 0 <= i < len(row["lines"]) for i in row["expected"])
        assert all(set(line) == {"text", "speaker", "date"} for line in row["lines"])


def test_adverse_calendar_and_role_families_present():
    by_name = {r["name"]: r for r in cases()}
    for name in ("leap_invalid", "invalid_day", "ambiguous_numeric", "wrong_day_month",
                 "qualifier_not_exact_date", "same_scope_conflict", "leading_conditional",
                 "conditional_date", "wrong_subject", "reversed_direction",
                 "date_not_quantity", "quantity_wrong_scope", "negated_quantity"):
        assert not by_name[name]["valid"]
    for name in ("mixed_format_scope", "iso_to_written", "leap_valid",
                 "before_after_distinct", "direction", "quantity_date"):
        assert by_name[name]["valid"]
