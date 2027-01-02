def test_switch_dispatch(monkeypatch):
    import reader
    import switch_reader
    import switch_control

    monkeypatch.setattr(switch_control, "read_control", lambda q, lines: {"answer": "control"})
    monkeypatch.setattr(switch_reader, "read_switch", lambda q, lines, verify: {"answer": str(verify)})
    for mode, expected in [("swcontrol", "control"), ("swroute", "False"), ("swverify", "True")]:
        assert reader.run(mode, "?", [])["answer"] == expected


def test_fusion_dispatch(monkeypatch):
    import reader
    import fusion_reader
    import fusion_parse

    monkeypatch.setattr(fusion_parse, "read_parse", lambda q, lines: {"answer": "parse"})
    monkeypatch.setattr(fusion_reader, "read_fusion", lambda q, lines, guard: {"answer": str(guard)})
    for mode, expected in [("fusefill", "False"), ("fuseguard", "True"), ("fuseparse", "parse")]:
        assert reader.run(mode, "?", [])["answer"] == expected


def test_focus_dispatch(monkeypatch):
    import reader
    import focus_reader

    def record(q, lines, **kwargs):
        return {"answer": None, "bindings": [], **kwargs}

    monkeypatch.setattr(focus_reader, "read_focus", record)
    for mode, clean, check in [("focusclean", True, False), ("focuscheck", False, True), ("focusboth", True, True)]:
        assert reader.run(mode, "?", []) == {"answer": None, "clean": clean, "check": check}


def test_venue_dispatch(monkeypatch):
    import reader
    import focus_reader
    import venue_intro
    import venue_reader

    monkeypatch.setattr(venue_intro, "strip_intro", lambda q: "clean")
    monkeypatch.setattr(focus_reader, "read_focus", lambda q, lines: {"answer": "old " + q})
    monkeypatch.setattr(venue_reader, "read_venue", lambda q, lines: {"answer": "new " + q})
    for mode, expected in [("venuescope", "new raw"), ("venueintro", "old clean"), ("venueboth", "new clean")]:
        assert reader.run(mode, "raw", [])["answer"] == expected


def test_prefix_dispatch(monkeypatch):
    import reader
    import prefix_trace
    import venue_reader

    monkeypatch.setattr(prefix_trace, "split_intro", lambda q: "structure")
    monkeypatch.setattr(prefix_trace, "normalize", lambda q, safe: str(safe))
    monkeypatch.setattr(venue_reader, "read_venue", lambda q, lines: {"answer": q})
    for mode, expected in [("prefixrule", "structure"), ("prefixnb", "False"), ("prefixsafe", "True")]:
        assert reader.run(mode, "raw", [])["answer"] == expected


def test_record_dispatch(monkeypatch):
    import reader
    import record_reader

    monkeypatch.setattr(record_reader, "read_record", lambda q, lines, **kw: {"answer": None, **kw})
    for mode, reports, calendar in [("recordsource", True, False), ("recorddate", False, True), ("recordboth", True, True)]:
        assert reader.run(mode, "?", []) == {"answer": None, "reports": reports, "calendar": calendar}


def test_dispute_dispatch(monkeypatch):
    import reader
    import dispute_graph
    import dispute_reader

    monkeypatch.setattr(dispute_graph, "read_graph", lambda q, lines: {"answer": "graph"})
    monkeypatch.setattr(dispute_reader, "read_dispute", lambda q, lines, scoped: {"answer": str(scoped)})
    for mode, expected in [("disputeveto", "False"), ("disputescope", "True"), ("disputegraph", "graph")]:
        assert reader.run(mode, "?", [])["answer"] == expected


def test_lineage_dispatch(monkeypatch):
    import reader
    import dispute_reader
    import lineage_reader

    monkeypatch.setattr(dispute_reader, "read_dispute", lambda q, lines: {"answer": None, "lines": lines})
    monkeypatch.setattr(lineage_reader, "read_lineage", lambda q, lines, **kw: {"answer": None, **kw})
    assert reader.run("linecontrol", "?", [{"text": "x", "turn": 4}])["lines"] == [{"text": "x"}]
    for mode, grouped, strict in [("linedate", False, False), ("lineturn", True, False), ("linestrict", True, True)]:
        assert reader.run(mode, "?", []) == {"answer": None, "grouped": grouped, "strict": strict}
