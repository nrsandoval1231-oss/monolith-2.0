"""Offline synthetic generation worker. No service ports or provider credentials."""
import base64
import gzip
import hashlib
import json
from pathlib import Path
import time


def load_requests(encoded):
    batches = json.loads(gzip.decompress(base64.b64decode(encoded)))
    for key, row in batches.items():
        if set(row) != {"question","lines"} or key != hashlib.sha256(json.dumps(row, sort_keys=True).encode()).hexdigest():
            raise ValueError("Invalid synthetic request")
        if any(set(line) != {"text","speaker","date"} for line in row["lines"]):
            raise ValueError("Unexpected field")
    return batches


MODEL = "Qwen/Qwen2.5-14B-Instruct"
REVISION = "cf98f3b3bbb457ad9e2bb7baf9a0125b6b88caa8"
SAMPLING = dict(temperature=0, seed=217, max_tokens=220)


def digest(value):
    return hashlib.sha256(json.dumps(value,sort_keys=True).encode()).hexdigest()


def specification():
    from local_llm import SYSTEM, SCHEMA
    return digest(dict(model=MODEL,revision=REVISION,prompt=SYSTEM,schema=SCHEMA,
                       sampling=SAMPLING,worker=hashlib.sha256(Path(__file__).read_bytes()).hexdigest()))


def cached(path, key, spec):
    record = json.loads(path.read_bytes())
    if record.get("key") != key or record.get("specification") != spec:
        raise ValueError("Mismatched generation identity")
    if record.get("sha256") != digest(record["body"]):
        raise ValueError("Changed cache entry")
    return record


def main():
    from vllm import LLM, SamplingParams
    from vllm.sampling_params import GuidedDecodingParams
    from local_llm import SYSTEM, SCHEMA
    rows = load_requests(Path("input.b64").read_text())
    spec = specification()
    llm = LLM(model=MODEL,revision=REVISION, max_model_len=4096,
              gpu_memory_utilization=0.89, enforce_eager=True, max_num_seqs=16)
    params = SamplingParams(**SAMPLING,
                            guided_decoding=GuidedDecodingParams(json=SCHEMA))
    for key, row in rows.items():
        output = Path(key+".reply")
        if output.exists():
            cached(output,key,spec)
            continue
        content = {"question":row["question"],
                   "excerpts":[dict(id=i, **line) for i,line in enumerate(row["lines"])]}
        messages = [{"role":"system","content":SYSTEM},
                    {"role":"user","content":json.dumps(content,ensure_ascii=False)}]
        start = time.perf_counter()
        response, = llm.chat(messages,params,use_tqdm=False)
        generated, = response.outputs
        result = {"key":key,"ms":1000*(time.perf_counter()-start),
                  "body":{"choices":[{"finish_reason":generated.finish_reason,
                                      "message":{"content":generated.text}}],
                          "usage":{"total_tokens":len(response.prompt_token_ids)+len(generated.token_ids)}}}
        result["specification"] = spec
        result["sha256"] = digest(result["body"])
        tmp = output.with_suffix(".tmp")
        tmp.write_text(json.dumps(result))
        tmp.replace(output)
        print("finished",key,flush=True)


if __name__ == "__main__":
    main()
