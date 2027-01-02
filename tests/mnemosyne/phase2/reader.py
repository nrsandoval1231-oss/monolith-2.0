"""JSONL interface for Phase 2 readers. One output record per input record."""
import json
import sys
from reason import symbolic
from reason_rank import retrieve

SEGMENT_MODES = ("segment", "modelsplit", "blend", "isolated", "joined", "preserved")
PLAN_MODES = ("planner", "cascade", "partition")
JOINT_MODES = ("joint", "probed")
GATED_MODES = ("gated", "repair")
INDEX_MODES = ("indexed", "indexedgate")
SCOPE_MODES = ("contrast", "scope")
BOUND_MODES = ("yearcheck", "bound")
ROLEBIND_MODES = ("rolebind",)
CACHE_MODES = ("cacheraw", "cachevote", "cachecheck")
CONDITIONAL_MODES = ("condraw", "condsplit", "condcount", "condrule", "condlearn", "scopeyear", "scopeorder", "timeverify", "timealign")
COUNT_MODES = ("countsyntax", "countmodel")
FACT_MODES = ("fact", "repeat")
CPU_MODES = ("linecpu", "repeatcpu", "factcpu")
SOFT_MODES = ("softline", "softrepeat", "softfact")

MODES = ("parallel", "contrastive", "graphloose", "graphstrict", "nameguard", "entityfirst", "pathreader", "typedpath", "parsedpath", "parseonly", "idveto", "idstate", "idrelation", "idproof", "idedges", "edgeproof", "edgeclause", "discourse", "discproof", "turnedge", "turndisc", "slotmatch", "slotalign", "slotmerge", "prefnorm", "prefguard", "prefboth", "interspan", "intercheck", "interboth", "eventframe", "answergap", "eventagree", "adjunctgap", "eventbound", "calposition", "calformat", "calboth", "measnarrow", "measbroad", "measguard", "swcontrol", "swroute", "swverify", "fusefill", "fuseguard", "fuseparse", "focusclean", "focuscheck", "focusboth", "venuescope", "venueintro", "venueboth", "prefixrule", "prefixnb", "prefixsafe", "recordsource", "recorddate", "recordboth", "disputeveto", "disputescope", "disputegraph", "linecontrol", "linedate", "lineturn", "linestrict", "pairlex", "pairframe", "pairagree", "verblex", "verbframe", "verbagree", "refutescope", "refutecheck", "refuteboth", "rivalanchor", "rivalvalue", "rivalboth", "evtail", "evpolarity", "evboth", "sourcebase", "sourcecontext", "sourceguard", "sourceboth", "attrslots", "attralign", "attragree", "refguard", "refread", "refboth", "dateblind", "dateaware", "polarity", "relfixed", "relation", "openfixed", "openframe") + SEGMENT_MODES + PLAN_MODES + JOINT_MODES + GATED_MODES + INDEX_MODES + SCOPE_MODES + BOUND_MODES + ROLEBIND_MODES + CACHE_MODES + CONDITIONAL_MODES + COUNT_MODES + FACT_MODES + CPU_MODES + SOFT_MODES + ("slot","span","atomic","extractive","decompose","symbolic","statistical","neural","local","hybrid","grounded","minimal","router","compact","timegraph","proofreader","checker","compose","capture","replay")

def writer_shape(result):
    """Use the existing single-answer envelope only for an identical singleton."""
    bindings = result.get("bindings")
    if isinstance(bindings, list) and len(bindings) == 1 and bindings[0] == {
            "text": result.get("answer"), "evidence": result.get("evidence")}:
        return {k: v for k, v in result.items() if k != "bindings"}
    return result


def run(mode, question, lines):
    if mode in ("relfixed", "relation"):
        from relation_reader import read_relation
        return writer_shape(read_relation(mode, question, lines))
    if mode in ("typedpath", "parsedpath"):
        from typed_paths import read_typed
        from scope_parser import parse_scopes
        return writer_shape(read_typed(question, lines, parser=parse_scopes if mode == "parsedpath" else None))
    if mode == "turnedge":
        mode = "idedges"
    if mode in ("idproof", "idedges", "edgeproof"):
        from relation_state import read_relation_state
        from edge_history import read_edges
        from proof_veto import validate_proof
        result = (read_relation_state if mode == "idproof" else read_edges)(question, lines)
        if mode != "idedges":
            result = validate_proof(question, lines, result)
        return writer_shape(result)
    if mode in ("linecontrol", "linedate", "lineturn", "linestrict"):
        from dispute_reader import read_dispute
        from lineage_reader import read_lineage
        if mode == "linecontrol":
            result = read_dispute(question, [{k: v for k, v in line.items() if k != "turn"} for line in lines])
        else:
            result = read_lineage(question, lines, grouped=mode != "linedate", strict=mode == "linestrict")
        if not result.get("answer"):
            result.pop("bindings", None)
        return writer_shape(result)
    if mode in ("refutescope", "refutecheck", "refuteboth"):
        from refute_reader import verify_answer
        return writer_shape(verify_answer(mode, question, lines))
    if mode in ("attrslots", "attralign", "attragree"):
        from attribute_reader import answer
        return writer_shape(answer(mode, question, lines))
    if mode in ("sourcebase", "sourcecontext", "sourceguard", "sourceboth"):
        from source_reader import verify_answer
        return writer_shape(verify_answer(mode, question, lines))
    if mode in ("evtail", "evpolarity", "evboth"):
        from evidence_reader import verify_answer
        return writer_shape(verify_answer(mode, question, lines))
    if mode in ("rivalanchor", "rivalvalue", "rivalboth"):
        from rival_reader import verify_answer
        return writer_shape(verify_answer(mode, question, lines))
    if mode in ("verblex", "verbframe", "verbagree"):
        from verb_reader import read_fallback
        result = read_fallback(mode, question, lines)
        if not result.get("answer"):
            result.pop("bindings", None)
        return writer_shape(result)
    if mode in ("pairlex", "pairframe", "pairagree"):
        from pair_reader import read_fallback
        result = read_fallback(mode, question, lines)
        if not result.get("answer"):
            result.pop("bindings", None)
        return writer_shape(result)
    if mode in ("disputeveto", "disputescope", "disputegraph"):
        if mode == "disputegraph":
            from dispute_graph import read_graph
            result = read_graph(question, lines)
        else:
            from dispute_reader import read_dispute
            result = read_dispute(question, lines, scoped=mode == "disputescope")
        if not result.get("answer"):
            result.pop("bindings", None)
        return writer_shape(result)
    if mode in ("recordsource", "recorddate", "recordboth"):
        from record_reader import read_record
        result = read_record(question, lines, reports=mode != "recorddate", calendar=mode != "recordsource")
        if not result.get("answer"):
            result.pop("bindings", None)
        return writer_shape(result)
    if mode in ("prefixrule", "prefixnb", "prefixsafe"):
        from prefix_trace import transform
        from venue_reader import read_venue
        result = read_venue(transform(mode, question), lines)
        if not result.get("answer"):
            result.pop("bindings", None)
        return writer_shape(result)
    if mode in ("venuescope", "venueintro", "venueboth"):
        from venue_intro import strip_intro
        from focus_reader import read_focus
        from venue_reader import read_venue
        query = question if mode == "venuescope" else strip_intro(question)
        result = read_focus(query, lines) if mode == "venueintro" else read_venue(query, lines)
        if not result.get("answer"):
            result.pop("bindings", None)
        return writer_shape(result)
    if mode in ("focusclean", "focuscheck", "focusboth"):
        from focus_reader import read_focus
        result = read_focus(question, lines, clean=mode != "focuscheck", check=mode != "focusclean")
        if not result.get("answer"):
            result.pop("bindings", None)
        return writer_shape(result)
    if mode in ("fusefill", "fuseguard", "fuseparse"):
        if mode == "fuseparse":
            from fusion_parse import read_parse
            result = read_parse(question, lines)
        else:
            from fusion_reader import read_fusion
            result = read_fusion(question, lines, guard=mode == "fuseguard")
        if not result.get("answer"):
            result.pop("bindings", None)
        return writer_shape(result)
    if mode in ("swcontrol", "swroute", "swverify"):
        if mode == "swcontrol":
            from switch_control import read_control
            result = read_control(question, lines)
        else:
            from switch_reader import read_switch
            result = read_switch(question, lines, verify=mode == "swverify")
        if not result.get("answer"):
            result.pop("bindings", None)
        return writer_shape(result)
    if mode in ("measnarrow", "measbroad", "measguard"):
        if mode == "measguard":
            from measure_guard import read_guard
            result = read_guard(question, lines)
        else:
            from measure_reader import read_measure
            result = read_measure(question, lines, broad=mode == "measbroad")
        if not result.get("answer"):
            result.pop("bindings", None)
        return writer_shape(result)
    if mode in ("calposition", "calformat", "calboth"):
        from calendar_projection import read_calendar
        result = read_calendar(question, lines, position=mode != "calformat", format_date=mode != "calposition")
        if not result.get("answer"):
            result.pop("bindings", None)
        return writer_shape(result)
    if mode == "adjunctgap":
        from adjunct_gap import read_adjunct
        return writer_shape(read_adjunct(question, lines))
    if mode == "eventbound":
        from event_boundary import read_boundary
        return writer_shape(read_boundary(question, lines))
    if mode in ("eventframe", "answergap", "eventagree"):
        from event_slots import read_events
        from answer_gap import read_gap
        if mode == "answergap":
            return writer_shape(read_gap(question, lines))
        frame = read_events(question, lines)
        if mode == "eventframe":
            return writer_shape(frame)
        gap = read_gap(question, lines)
        if frame["answer"] and all(frame.get(k) == gap.get(k) for k in ("answer", "evidence", "bindings")):
            return writer_shape(frame)
        return dict(answer=None, evidence=[], tokens=0, countTrace=frame["countTrace"])
    if mode in ("interspan", "intercheck", "interboth"):
        from slot_align import read_align
        from interrogative import extract_requests
        from typed_verifier import verify_typed
        query = question if mode == "intercheck" else extract_requests(question)
        proposal = read_align(query, lines)
        issued = bool(proposal["answer"])
        reason = "unchecked"
        if mode != "interspan":
            proposal, reason = verify_typed(query, lines, proposal)
        trace = dict(proposal["countTrace"], changed=query != question, proposed=issued,
                     issued=bool(proposal["answer"]), reason=reason)
        return writer_shape(dict(proposal, countTrace=trace))
    if mode in ("prefnorm", "prefguard", "prefboth"):
        from slot_align import read_align
        from request_context import normalize_requests
        from assignment_guard import guard_assignment
        query = question if mode == "prefguard" else normalize_requests(question)
        proposal = read_align(query, lines)
        if mode != "prefnorm":
            proposal = guard_assignment(query, lines, proposal)
        return writer_shape(proposal)
    if mode in ("slotmatch", "slotalign", "slotmerge"):
        from slot_match import read_match
        from slot_align import read_align
        if mode == "slotalign":
            return writer_shape(read_align(question, lines))
        first = read_match(question, lines)
        if mode == "slotmatch":
            return writer_shape(first)
        other = read_align(question, lines)
        if not first["answer"]:
            return writer_shape(other)
        if other["answer"] and (first["answer"] != other["answer"]
                                or first["evidence"] != other["evidence"]):
            return dict(answer=None, evidence=[], tokens=0, countTrace=first["countTrace"])
        return writer_shape(first)
    if mode in ("refguard", "refread", "refboth"):
        from discourse_reader import read_discourse
        from reference_reader import read_reference
        from reference_guard import validate_reference
        proposal = (read_discourse if mode == "refguard" else read_reference)(question, lines)
        if mode != "refread":
            proposal = validate_reference(question, lines, proposal)
        return writer_shape(proposal)
    if mode == "turndisc":
        mode = "discourse"
    if mode in ("edgeclause", "discourse", "discproof"):
        from edge_history import read_edges
        from discourse_reader import read_discourse
        from clause_verifier import validate_clauses
        result = (read_edges if mode == "edgeclause" else read_discourse)(question, lines)
        if mode != "discourse":
            result = validate_clauses(question, lines, result)
        return writer_shape(result)
    if mode == "idrelation":
        from relation_state import read_relation_state
        return writer_shape(read_relation_state(question, lines))
    if mode == "idveto":
        from identity_veto import read_veto
        return writer_shape(read_veto(question, lines))
    if mode == "idstate":
        from identity_state import read_state
        return writer_shape(read_state(question, lines))
    if mode == "parseonly":
        from path_reader import read_path
        from scope_parser import parse_scopes
        return writer_shape(read_path(question, lines, parser=parse_scopes))
    if mode == "pathreader":
        from path_reader import read_path
        return writer_shape(read_path(question, lines))
    if mode == "nameguard":
        from name_guard import read_named
        return writer_shape(read_named(question, lines))
    if mode == "entityfirst":
        from entity_reader import read_entity
        return writer_shape(read_entity(question, lines))
    if mode in ("graphloose", "graphstrict"):
        from evidence_graph import read_graph
        return writer_shape(read_graph(mode, question, lines))
    if mode == "parallel":
        from date_reader import read_date
        from parallel_slots import requests
        return writer_shape(read_date("dateaware", question, lines, requests_fn=requests))
    if mode == "contrastive":
        from contrast_roles import read_contrast
        return writer_shape(read_contrast(question, lines))
    if mode in ("dateblind", "dateaware"):
        from date_reader import read_date
        return writer_shape(read_date(mode, question, lines))
    if mode in ("openfixed", "openframe"):
        from open_frames import read_open
        return writer_shape(read_open(mode, question, lines))
    if mode == "polarity":
        from polarity import read_guarded
        return writer_shape(read_guarded(question, lines))
    if mode in SOFT_MODES:
        from soft_binding import read_soft
        return read_soft(mode, question, lines)
    if mode in CPU_MODES:
        from cpu_binding import read_cpu
        return read_cpu(mode, question, lines)
    if mode == "fact":
        from fact_reader import read_fact
        return read_fact(question, lines)
    if mode == "repeat":
        from count_reader import read_count
        return read_count("countmodel", question, lines)
    if mode in COUNT_MODES:
        from count_reader import read_count
        return read_count(mode, question, lines)
    if mode in CONDITIONAL_MODES:
        from conditional_cache import read_conditional
        return writer_shape(read_conditional(mode, question, lines))
    if mode in CACHE_MODES:
        from cache_reader import read_cache
        return writer_shape(read_cache(mode, question, lines))
    if mode in ROLEBIND_MODES:
        from rolebind_reader import read_rolebind
        return read_rolebind(question, lines)
    if mode in BOUND_MODES:
        from bound_reader import read_bound
        return read_bound(mode, question, lines)
    if mode in SCOPE_MODES:
        from scope_reader import read_scope
        return read_scope(mode, question, lines)
    if mode in INDEX_MODES:
        from index_reader import read_index
        return read_index(mode, question, lines)
    if mode not in MODES:
        raise ValueError("unknown reader mode")
    if mode in GATED_MODES:
        from gated_reader import read_gated
        return read_gated(mode, question, lines)
    if mode in JOINT_MODES:
        from joint_plan import joint_plan
        return joint_plan(question, lines)
    if mode in SEGMENT_MODES:
        from segment_reader import read_parts
        return read_parts(mode, question, lines)
    if mode in PLAN_MODES:
        from plan_reader import read_plan
        return read_plan(mode, question, lines)
    if mode == "slot":
        from slot_reader import slot_reader
        return slot_reader(question, lines)
    if mode == "span":
        from span_reader import span_reader
        return span_reader(question, lines)
    if mode in ("capture", "replay"):
        from offline import exchange
        return exchange(mode,question,lines)
    if mode == "atomic":
        from extractive import atomic
        return atomic(question, lines)
    if mode == "extractive":
        from extractive import extractive
        return extractive(question, lines)
    if mode == "decompose":
        from decompose import decompose
        return decompose(question, lines)
    if mode == "router":
        from router import router
        return router(question,lines)
    if mode == "compact":
        from compact import compact
        return compact(question,lines)
    if mode == "proofreader":
        from proofreader import proofreader
        return proofreader(question,lines)
    if mode == "checker":
        from checker import checker
        return checker(question,lines)
    if mode in ("timegraph","compose"):
        from timegraph import timegraph
        from grounded import result
        decision = timegraph(question,lines)
        if mode == "timegraph":
            return decision if decision is not None else symbolic(question,lines)
        if decision is not None:
            return decision
        from compose import compose
        return compose(question,lines)
    if mode == "symbolic":
        return symbolic(question, lines)
    if mode in ("statistical","neural"):
        selected = retrieve(question, lines, mode)
        answer = symbolic(question, [lines[i] for i in selected])
        answer["evidence"] = [selected[i] for i in answer["evidence"]]
        return answer
    if mode == "hybrid":
        answer = symbolic(question, lines)
        if answer["answer"] is not None:
            return answer
    from local_llm import infer
    if mode == "minimal":
        from minimal import minimal
        return minimal(question, lines, infer)
    if mode == "grounded":
        from grounded import grounded
        return grounded(question, lines, infer)
    return infer(question, lines)

def main():
    if len(sys.argv) != 2 or sys.argv[1] not in MODES:
        raise SystemExit("usage: reader.py " + "|".join(MODES))
    for line in sys.stdin:
        row = json.loads(line)
        result = run(sys.argv[1], row["question"], row["lines"])
        print(json.dumps(result, ensure_ascii=True), flush=True)

if __name__ == "__main__":
    main()
