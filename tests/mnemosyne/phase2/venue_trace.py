"""Record which synthetic development questions activate the introduction rule."""
import json
from pathlib import Path
import sys

from venue_intro import strip_intro


def trace(bank):
    return [{"id": c["id"], "query": strip_intro(c["question"])} for c in bank]


if __name__ == "__main__":
    print(json.dumps(trace(json.loads(Path(sys.argv[1]).read_bytes())), sort_keys=True))
