"""JSONL interface for Phase 2 readers. One output record per input record."""
import json
import sys
from reason import symbolic
from reason_rank import retrieve

MODES = ("symbolic","statistical","neural","local","hybrid","grounded","minimal")

def run(mode, question, lines):
    if mode not in MODES:
        raise ValueError("unknown reader mode")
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
