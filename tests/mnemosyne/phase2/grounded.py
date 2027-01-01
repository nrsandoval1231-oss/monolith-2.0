"""Compose a reader with a query-scoped evidence graph and exact arithmetic."""
from datetime import date
import re

STOP = set("""the and for are did were how when where why who with was this that their from have had
will what which now about only into once they them she him has our before after took place you would
event session workshop class meeting project booking booked time day days date count each first second
held earlier been please using total many number actual current another than does supplied received
seats kits more across most any two between approved approval room venue lead coordinating charge
separately thanks see understood got update user assistant chatgpt imported chat""".split())
ISO = re.compile(r"\b\d{4}-\d{2}-\d{2}\b")
VALUE = re.compile(r"(?<![\w.,+-])\d+(?!\w|[.,]\d)")
UNKNOWN = re.compile(r"\b(?:not sure|unsure|unknown|cannot remember|don't know|unclear|unresolved)\b",re.I)


def terms(text):
    return set(re.findall(r"[a-z]{3,}", text.casefold())) - STOP


def result(value=None, ids=(), calc=""):
    return {"answer":None if value is None else str(value),"evidence":sorted(set(ids)),
            "calc":calc,"tokens":0}


def facts(question, lines):
    q = terms(question)
    tokens = [terms(l["text"]) for l in lines]
    # An explicit question entity outranks incidental overlap. Common verbs
    # and pronouns are not entity links.
    direct = {i for i,t in enumerate(tokens) if q & t}
    return direct, tokens


def event_terms(text):
    forms = {
        "start": "start", "starts": "start", "started": "start", "starting": "start",
        "begin": "start", "began": "start", "begins": "start", "beginning": "start",
        "end": "end", "ends": "end", "ended": "end", "ending": "end",
        "finish": "end", "finished": "end", "finishes": "end",
        "open": "open", "opened": "open", "close": "close", "closed": "close",
    }
    return {forms.get(word, word) for word in terms(text)}


def compute(question, lines, direct):
    q = question.casefold()
    calendar = re.search(r"\b(days?|elapsed|earlier|earliest|first|later|latest)\b", q)
    if calendar:
        dated = []
        for i in sorted(direct):
            text = lines[i]["text"]
            matches = ISO.findall(text)
            if not matches:
                continue
            if len(matches)!=1 or UNKNOWN.search(text) or re.search(r"\b(?:not|maybe|perhaps|planned)\b",text,re.I):
                return result()
            try:
                dated.append((date.fromisoformat(matches[0]),i))
            except ValueError:
                return result()
        if len(dated) == 2:
            (early,i),(late,j) = sorted(dated)
            if re.search(r"\b(day|days|elapsed)\b",q):
                directed = re.search(r"\bfrom\s+(.+?)\s+(?:to|until|through)\s+(.+?)[?!.]?$",q)
                if directed:
                    start,end = (event_terms(s) for s in directed.groups())
                    dated_terms = {k:event_terms(lines[k]["text"]) for k in (i,j)}
                    starts = [k for k,t in dated_terms.items() if start and start <= t]
                    ends = [k for k,t in dated_terms.items() if end and end <= t]
                    if len(starts)!=1 or len(ends)!=1 or starts[0]==ends[0]:
                        return result()
                    if starts[0] != i or ends[0] != j:
                        return result()
                n = (late-early).days
                return result(n,[i,j],f"{late} - {early} = {n} days")
            if early != late:
                chosen = j if re.search(r"\b(later|latest)\b",q) else i
                names = terms(question) & terms(lines[chosen]["text"])
                if len(names)==1:
                    return result(next(iter(names)),[i,j])
    subtract = re.search(r"\b(difference|more|larger|fewer|remain|remaining|left|less)\b",q)
    addition = re.search(r"\b(altogether|total|combined|sum|across|in all)\b",q)
    if not subtract and not addition:
        return None
    values = []
    for i in sorted(direct):
        text = lines[i]["text"]
        if ISO.search(text) or UNKNOWN.search(text):
            continue
        found = VALUE.findall(text)
        if len(found)>1 or re.search(r"\b(?:not|around|roughly|approximately)\b",text,re.I):
            return result()
        if len(found)==1:
            values.append((int(found[0]),i))
    if len(values)!=2:
        return None
    (a,i),(b,j) = sorted(values,reverse=True)
    if subtract and re.search(r"\b(remain|left|remaining)\b",q):
        if not re.search(r"\b(started|initial|initially|stock|began|had)\b",lines[i]["text"],re.I):
            return result()
    sign,n = ("-",a-b) if subtract else ("+",a+b)
    return result(n,[i,j],f"{a} {sign} {b} = {n}")


def grounded(question, lines, infer):
    # Exclude transport headers and acknowledgments from inference. Preserve original offsets.
    kept = [i for i,l in enumerate(lines) if not re.fullmatch(
        r"(?:ChatGPT · Imported chat|thanks|okay|understood|got it|I see|thanks for the update)[.!]?", l["text"].strip(),re.I)]
    if len(kept) < len(lines):
        if not kept:
            return result()
        proposal = grounded(question, [lines[i] for i in kept], infer)
        proposal["evidence"] = [kept[i] for i in proposal["evidence"]]
        return proposal
    direct, tokens = facts(question, lines)
    exact = compute(question,lines,direct)
    if exact is not None:
        return exact
    if any(UNKNOWN.search(lines[i]["text"]) for i in direct):
        return result()
    if re.search(r"\b(?:paid|payer|covered the cost)\b",question,re.I):
        if not any((terms(question)-{"paid","payer","covered","cost","supplies","materials"}) & tokens[i]
                   and re.search(r"\b(?:paid|payer|covered the cost)\b",lines[i]["text"],re.I)
                   for i in direct):
            return result()
    if re.search(r"\b(?:you or|which of us|me or you)\b",question,re.I):
        suggested = [i for i in direct if re.search(r"\b(?:suggest|propose|recommend|let's use)\b",lines[i]["text"],re.I)]
        if len(suggested)==1:
            return result(lines[suggested[0]]["speaker"],suggested)
    # Only retain graph edges connecting explicit query/answer entities.
    output = infer(question,lines)
    if output["answer"] is None or output.get("invalid"):
        return output
    ids = set(output["evidence"])
    # Include adjacent sentences from the same dated account if a contrast or
    # correction names the question subject in one sentence and its value in another.
    for i in tuple(ids):
        for j in (i-1,i+1):
            if j in direct and lines[j]["date"] == lines[i]["date"] and lines[j]["speaker"] == lines[i]["speaker"]:
                if re.search(r"\b(?:wrong|corrected|revised|correction|rather|instead|not)\b",
                             lines[j]["text"]+" "+lines[i]["text"],re.I):
                    ids.add(j)
    answer_words = terms(output["answer"])
    endpoints = {i for i,t in enumerate(tokens) if t & answer_words}
    for a in direct:
        for b in endpoints:
            for bridge in (tokens[a] & tokens[b]) - answer_words:
                if sum(bridge in t for t in tokens) <= 5:
                    ids.update((a,b))
                    # Include earlier state only when an explicit revision links them.
                    if any(re.search(r"\b(?:now|current|correction|new|moved|instead|replacing|wrong|changed)\b",
                                     lines[i]["text"],re.I) for i in (a,b)):
                        ids.update(i for i,t in enumerate(tokens) if bridge in t)
    output["evidence"] = sorted(ids)
    return output
