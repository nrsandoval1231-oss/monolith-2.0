"""Supply explicit roles alongside the original ambiguous value-only controls."""
import json
from pathlib import Path

from claim_order import should_reverse

ROLES = (
    ("departure point", "destination"), ("architect", "contractor"),
    ("opening bid", "closing bid"), ("source", "mouth"),
    ("chaired the meeting", "recorded the minutes"), ("old platform", "new platform"),
    ("morning lecture", "evening lecture"), ("maximum load", "empty weight"),
    ("written in", "translated into"), ("first prize", "second prize"),
    ("sender", "recipient"), ("shelf that held the maps", "shelf that held the atlases"),
    ("planned departure time", "actual departure time"), ("first elected treasurer", "current treasurer"),
    ("width of the east door", "width of the west door"), ("initial inspection result", "follow-up result"),
    ("ship that rescued the crew", "damaged ship"), ("fee for members", "fee for guests"),
)


def probe():
    cases = json.loads(Path(__file__).with_name("scope_transfer.json").read_bytes())
    for case, roles in zip((c for c in cases if "claims" in c), ROLES, strict=True):
        # Ignore the original order label. Construct both arrangements from scratch.
        statements = [f"{role}: {value}." for role, value in zip(roles, case["claims"], strict=True)]
        for reverse in (False, True):
            claims = statements[::-1] if reverse else statements
            yield dict(question=case["question"], claims=claims, reverse=reverse,
                       observed=should_reverse(case["question"], claims))


if __name__ == "__main__":
    print(json.dumps(list(probe()), sort_keys=True))
