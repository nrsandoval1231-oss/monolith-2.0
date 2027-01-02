"""Match requested roles to literal evidence with an optional subject fence."""
from itertools import permutations
import re

from date_reader import _YEAR, _context
from fact_reader import _claim_key
from open_frames import _open_atoms, _tokens, _stem, _TEMP, _PLACE

_WORD = re.compile(r"[\w]+(?:['’]s)?", re.UNICODE)
_STOP = set(_tokens("who what when where which how why tell give provide identify name list "
                    "for about regarding concerning and or the a an is are was were did does "
                    "do in on at by of to from with it its that this their"))
_NUMBER = re.compile(r"\b(?:\d+(?:[.,]\d+)?|zero|one|two|three|four|five|six|seven|eight|"
                     r"nine|ten|eleven|twelve|thirteen|twenty|thirty|forty|fifty|hundred|"
                     r"thousand|million|billion)\b", re.I)
_NUM_ROLE = re.compile(r"\b(?:how many|how much|budget|capacity|cost|price|weight|height|width|"
                       r"length|duration|total|amount|quantity|revenue|population|percentage|rate)\b", re.I)
_UNCERTAIN = re.compile(r"\b(?:maybe|perhaps|possibly|might|unclear|unknown|unconfirmed|"
                        r"allegedly|rumou?red|not|never)\b", re.I)
_NAME = re.compile(r"\b[A-Z][a-z]+\b")


def _content(text):
    return _context(text) - _STOP


def _subject(question, roles, claims):
    """Find a residual question phrase attested across source clauses."""
    role_words = set().union(*(_content(r) for r in roles))
    words = list(_WORD.finditer(question))
    runs, run = [], []
    for m in words:
        raw = re.sub(r"['’]s$", "", m.group(), flags=re.I)
        stem = _stem(raw.casefold())
        if stem in _STOP or stem in role_words or _YEAR.fullmatch(raw):
            if run:
                runs.append(run)
                run = []
        else:
            run.append((stem, raw[0].isupper()))
    if run:
        runs.append(run)
    claim_words = [_tokens(c) for c in claims]
    candidates = {}
    for run in runs:
        for start in range(len(run)):
            for end in range(start + 1, len(run) + 1):
                phrase = tuple(w for w, _ in run[start:end])
                size = len(phrase)
                support = sum(any(tuple(words[i:i + size]) == phrase
                                  for i in range(len(words) - size + 1))
                              for words in claim_words)
                if support:
                    rank = (any(cap for _, cap in run[start:end]), len(phrase), support)
                    candidates[phrase] = max(rank, candidates.get(phrase, (False, 0, 0)))
    if not candidates:
        return set()
    best = max(candidates.values())
    winners = [p for p, rank in candidates.items() if rank == best]
    return set(winners[0]) if len(winners) == 1 else set()


def _role_score(role, claim, distinctive, subject):
    words = _content(claim)
    hits = distinctive & words
    wh = re.search(r"\b(who|when|where)\b", role, re.I)
    if not hits and not wh:
        return 0
    if _NUM_ROLE.search(role) and not _NUMBER.search(_YEAR.sub("", claim)):
        return 0
    if wh:
        kind = wh[1].lower()
        if kind == "when" and not _TEMP.search(claim):
            return 0
        if kind == "where" and not any(not _TEMP.search(m[1]) for m in _PLACE.finditer(claim)):
            return 0
        if kind == "who":
            names = {_stem(m.group().casefold()) for m in _NAME.finditer(claim)}
            if not (names - subject - words.intersection(distinctive)):
                return 0
    return (len(hits) / len(distinctive) if distinctive else 0) + bool(wh) * .5


def read_graph(mode, question, lines, roles_fn=None, event_years_fn=None):
    if mode not in ("graphloose", "graphstrict"):
        raise ValueError("unknown graph reader mode")
    if roles_fn is None:
        from role_spans import roles
        roles_fn = roles
    if event_years_fn is None:
        from date_roles import event_years
        event_years_fn = event_years
    roles = roles_fn(question)
    count = len(roles)
    empty = {"answer": None, "evidence": [], "tokens": 0,
             "countTrace": {"count": count or 1, "tokens": 0, "invalid": False}}
    if count not in (1, 2):
        return empty
    atoms, origins = _open_atoms(lines)
    unique = {}
    for i, atom in enumerate(atoms):
        unique.setdefault(_claim_key(atom["text"]), i)
    indices = list(unique.values())
    claims = [atoms[i]["text"] for i in indices]
    subject = _subject(question, roles, claims)
    if mode == "graphstrict" and not subject:
        return empty
    contexts = [_content(role) for role in roles]
    common = set.intersection(*contexts) if count > 1 else set()
    years = set(_YEAR.findall(question))
    options = []
    for role, context in zip(roles, contexts):
        role_years = set(_YEAR.findall(role)) or (years if len(years) == 1 else set())
        scores = {}
        for i in indices:
            claim = atoms[i]["text"]
            if _UNCERTAIN.search(claim):
                continue
            if not common <= _content(claim):
                continue
            if role_years and not role_years <= set(event_years_fn(claim)):
                continue
            if mode == "graphstrict" and not subject <= _content(claim):
                continue
            score = _role_score(role, claim, context - common - subject, subject)
            if score > 0:
                scores[i] = score
        options.append(scores)
    ranked = [(sum(options[j][i] for j, i in enumerate(a)), a)
              for a in permutations(indices, count)
              if all(i in options[j] for j, i in enumerate(a))]
    ranked.sort(key=lambda item: (-item[0], item[1]))
    if not ranked or (len(ranked) > 1 and ranked[0][0] - ranked[1][0] < .15):
        return empty
    chosen = ranked[0][1]
    texts = [atoms[i]["text"] for i in chosen]
    return {**empty, "answer": "; ".join(texts),
            "evidence": sorted({origins[i] for i in chosen}),
            "bindings": [{"text": atoms[i]["text"], "evidence": [origins[i]]} for i in chosen]}
