"""Conservative compositional reader for explicit conversational facts."""
from dataclasses import dataclass
from datetime import date, datetime
import re

# Surface forms share a predicate while retaining argument direction.
VERBS = {
    "assign": "assigned assigns assign assigning allocated allocates allocate",
    "manage": "manages managed manage supervises supervised supervises supervise",
    "report": "reports reported report",
    "lead": "leads led lead",
    "host": "hosts hosted host",
    "hold": "holds held hold",
    "reserve": "reserves reserved reserve booked books book",
    "approve": "approves approved approve authorized authorizes authorize",
    "deliver": "delivers delivered deliver supplied supplies supply",
    "receive": "receives received receive got gets get",
    "need": "needs needed need requires required require",
    "start": "starts started start begins began begin",
    "end": "ends ended end finishes finished finish",
    "meet": "meets met meet",
    "visit": "visits visited visit",
    "cost": "costs cost",
    "have": "has had have",
    "contain": "contains contained contain",
    "include": "includes included include",
    "sign": "signs signed sign",
    "cancel": "cancels canceled cancelled cancel",
    "choose": "chooses chose chosen choose selected selects select",
    "move": "moves moved move",
    "send": "sends sent send",
    "bring": "brings brought bring",
    "work": "works worked work",
    "say": "says said say",
}
FORM = {word: root for root, forms in VERBS.items() for word in forms.split()}
V = "|".join(sorted(FORM, key=len, reverse=True))
CORRECTION = re.compile(r"^(?:correction|update|actually|instead|to correct that|rather|sorry)[,:;\s]+", re.I)
UNCERTAIN = re.compile(r"\b(?:maybe|perhaps|might|possibly|probably|tentative|proposed|planned|planning|would|could|will|should|if|unless|whether)\b", re.I)
NEG = re.compile(r"\b(?:not|never|no longer|didn.t|wasn.t|isn.t|hasn.t|cannot|can.t)\b", re.I)
DATE = re.compile(r"\b(?:\d{4}-\d{2}-\d{2}|(?:January|February|March|April|May|June|July|August|September|October|November|December|Jan|Feb|Mar|Apr|Jun|Jul|Aug|Sep|Oct|Nov|Dec)\.?\s+\d{1,2}(?:st|nd|rd|th)?,?\s+\d{4}|\d{1,2}\s+(?:January|February|March|April|May|June|July|August|September|October|November|December)\s+\d{4})\b", re.I)
NUM = {"zero":0,"one":1,"two":2,"three":3,"four":4,"five":5,"six":6,"seven":7,"eight":8,"nine":9,"ten":10,"eleven":11,"twelve":12,"twenty":20}
NUMBER = r"(?:\d+(?:\.\d+)?|" + "|".join(NUM) + r")"
STOP = set("a an the of for on in at to from by with and or was were is are be been being did does do has have had what which who whom where when how many much days day currently current now then me my i you your it its that this".split())

def clean(s):
    return re.sub(r"^(?:the|a|an)\s+", "", s.strip(" ,.!?"), flags=re.I).strip()

def key(s):
    return " ".join(clean(s).casefold().split())

def words(s):
    return {FORM.get(w, w[:-1] if w.endswith("s") and len(w)>4 else w)
            for w in re.findall(r"[\w]+", s.casefold()) if w not in STOP}

def same(a,b):
    return key(a)==key(b) or bool(words(a) and words(a)==words(b))

def dateval(s):
    s = re.sub(r"(?<=\d)(?:st|nd|rd|th)\b", "", s, flags=re.I).replace(",", "").replace(".", "")
    for fmt in ("%Y-%m-%d", "%B %d %Y", "%b %d %Y", "%d %B %Y"):
        try:
            return datetime.strptime(s, fmt).date()
        except ValueError:
            pass
    return None

@dataclass
class Fact:
    subject: str
    verb: str
    obj: str
    index: int
    speaker: str
    corrected: bool = False
    condition: str = ""
    negative: bool = False
    actor: str = ""

def sentences(lines):
    for i,line in enumerate(lines):
        for sentence in re.split(r"(?<=[.!?])\s+|\n+", str(line.get("text",""))):
            if sentence.strip():
                yield i, line.get("speaker",""), sentence.strip()

def parse(lines):
    facts=[]
    for i,speaker,s in sentences(lines):
        if s.endswith("?"):
            continue
        corrected=bool(CORRECTION.match(s))
        s=CORRECTION.sub("",s).strip().rstrip(".!")
        condition=""
        c=re.fullmatch(r"(?:if|provided that|once|after)\s+(.+?),\s*(.+)",s,re.I)
        if c:
            condition,s=c.groups()
        else:
            c=re.fullmatch(r"(.+?)\s+(?:only if|provided that|once|after)\s+(.+)",s,re.I)
            if c:
                s,condition=c.groups()
        if re.search(r"\b(?:maybe|perhaps|might|possibly|probably|tentative|proposed|planned|planning|would|could|will|should|unless|whether)\b",s,re.I):
            continue
        # Expand auxiliary contractions before parsing so explicit denials
        # retain the same arguments as their affirmative counterparts.
        contractions={"doesn't":"does not","don't":"do not","didn't":"did not",
                      "isn't":"is not","wasn't":"was not","weren't":"were not",
                      "aren't":"are not","hasn't":"has not","haven't":"have not",
                      "can't":"can not","cannot":"can not","won't":"will not"}
        s=re.sub(r"\b(?:"+"|".join(map(re.escape,contractions))+r")\b",
                 lambda m:contractions[m.group().lower().replace("’","'")],
                 s.replace("’","'"),flags=re.I)
        negative=bool(NEG.search(s))
        location=re.fullmatch(r"(.+?)\s+(?:is|was|takes place|took place|will take place)\s+(?:(?:not|never)\s+)?(?:at|in|on)\s+(.+)",s,re.I)
        if location:
            subject,obj=location.groups()
            facts.append(Fact(clean(subject),"locate",clean(obj),i,speaker,corrected,condition,negative))
            continue
        role=re.fullmatch(r"(.+?)\s+(?:is|was)\s+(?:(?:not|never)\s+)?(?:responsible for|in charge of)\s+(.+)",s,re.I)
        if role:
            subject,obj=role.groups()
            facts.append(Fact(clean(subject),"lead",clean(obj),i,speaker,corrected,condition,negative))
            continue
        permission=re.fullmatch(rf"(.+?)\s+(?:may|can|is (?:not )?(?:allowed|permitted) to)\s+(?:(?:not|never)\s+)?(?:({V}))\s+(.+)",s,re.I)
        if permission:
            subject,verb,obj=permission.groups()
            facts.append(Fact(clean(subject),"permit:"+FORM[verb.casefold()],clean(obj),i,speaker,corrected,condition,negative))
            continue
        s=re.sub(r"\b(?:did not|does not|do not|has not|have not|was not|is not|were not|are not|not|never|no longer)\s+", "", s,flags=re.I)
        # Explicit passive assignment and reservation.
        p=re.fullmatch(r"(.+?)\s+(?:was|is|were|has been)\s+(assigned|allocated|approved|reserved|booked|hosted|held|delivered|sent)\s+(?:to|by|at|for)\s+(.+)",s,re.I)
        actor=""
        if p:
            a,v,b=p.groups()
            verb=FORM[v.casefold()]
            if verb=="assign":
                subj,obj=a,b
            elif verb in ("approve","deliver","send"):
                subj,obj=b,a
            else:
                subj,obj=a,b
        else:
            m=re.fullmatch(rf"(.+?)\s+({V})\b(?:\s+(.+))?",s,re.I)
            if not m:
                continue
            subj,v,obj=m.groups()
            verb=FORM[v.casefold()]
            obj=obj or ""
            if verb=="assign":
                parts=re.fullmatch(r"(.+?)\s+to\s+(.+)",obj,re.I)
                if parts:
                    a,b=parts.groups()
                    actor=subj
                    # A bare personal name before "to" is the assignee.
                    if re.fullmatch(r"[A-Z][a-z]+(?:\s+[A-Z][a-z]+)*",a) and not re.match(r"(?:the|a|an)\s",a,re.I):
                        subj,obj=a,b
                    else:
                        subj,obj=b,a
                else:
                    continue
        if key(subj) in ("i","we","you"):
            subj= "user" if key(subj) in ("i","we") and speaker=="user" else ("assistant" if key(subj) in ("i","we") else ("assistant" if speaker=="user" else "user"))
        obj=re.sub(r"^(?:to|at|on|by|for|from)\s+", "",obj,flags=re.I)
        facts.append(Fact(clean(subj),verb,clean(obj),i,speaker,corrected,condition,negative,actor))
    return facts

def active(facts):
    result=[]
    for f in facts:
        if f.corrected:
            result=[g for g in result if not (
                g.verb==f.verb and same(g.condition,f.condition) and
                (same(g.subject,f.subject) or (f.verb=="assign" and same(g.obj,f.obj))))]
        result.append(f)
    return result

def result(answer, ids):
    return {"answer":str(answer) if answer is not None else None,"evidence":sorted(set(ids)),"tokens":0}

def unique(candidates):
    vals={key(a) for a,_ in candidates if a}
    if len(vals)!=1:
        return result(None,[])
    return result(candidates[0][0],[i for _,ids in candidates for i in ids])

def contradictions(facts):
    """Return source indices for unresolved opposite claims on the same relation."""
    fs=active(facts)
    return {f.index for f in fs for g in fs
            if f.negative != g.negative and f.verb==g.verb
            and same(f.subject,g.subject) and same(f.obj,g.obj)
            and same(f.condition,g.condition)}


def condition_evidence(condition, facts):
    if not condition:
        return []
    wanted=words(condition)
    conflicts=contradictions(facts)
    hits=[f for f in facts if f.index not in conflicts and not f.condition and not f.negative
          and wanted and wanted<=words(f.subject+" "+f.verb+" "+f.obj)]
    return [f.index for f in hits] if hits else None

def eligible(facts):
    fs=active(facts)
    out=[]
    for f in fs:
        support=condition_evidence(f.condition,fs)
        if not f.negative and support is not None:
            out.append((f,[f.index,*support]))
    return out

def query(question):
    q=question.strip().rstrip("?").strip()
    # Return requested argument, predicate, fixed argument and optional attribution.
    patterns=[
        (rf"who\s+(?:was|is|were|are)\s+({V})\s+(.+)", "subject"),
        (rf"who\s+(?:did|does|do)\s+(.+?)\s+({V})\s+(.+)", "attribution"),
        (rf"who\s+({V})\s+(.+)", "subject"),
        (rf"(?:what|where|when|which(?:\s+\w+)?)\s+(?:did|does|do)\s+(.+?)\s+({V})(?:\s+.*)?", "object"),
        (rf"(?:what|where|when|which(?:\s+\w+)?)\s+(?:is|was|are|were)\s+(.+?)\s+({V})(?:\s+.*)?", "object"),
        (rf"(?:what|where|when|which(?:\s+\w+)?)\s+({V})\s+(.+)", "subject"),
    ]
    for p,kind in patterns:
        m=re.fullmatch(p,q,re.I)
        if not m: continue
        g=m.groups()
        if kind=="attribution":
            return kind,FORM[g[1].casefold()],clean(g[2]),clean(g[0])
        if kind=="object":
            return kind,FORM[g[1].casefold()],clean(g[0]),""
        return kind,FORM[g[0].casefold()],clean(g[1]),""
    return None

def symbolic(question, lines):
    facts=parse(lines)
    answer=_symbolic(question, facts)
    # A candidate supported by a disputed claim cannot be returned as fact.
    if set(answer["evidence"]) & contradictions(facts):
        return result(None,[])
    return answer


def _symbolic(question, facts):
    fs=eligible(facts)
    q=question.strip().rstrip("?").strip()
    location=re.fullmatch(r"(?:where|when)\s+(?:is|was|does|did)\s+(.+?)(?:\s+(?:take place|happen))?",q,re.I)
    if location:
        hits=[(f.obj,ids) for f,ids in fs if f.verb=="locate" and same(f.subject,location[1])]
        if hits: return unique(hits)
    role=re.fullmatch(r"who\s+(?:is|was)\s+(?:responsible for|in charge of)\s+(.+)",q,re.I)
    if role:
        return unique([(f.subject,ids) for f,ids in fs if f.verb=="lead" and same(f.obj,role[1])])
    permission=re.fullmatch(rf"(?:can|may|is it (?:okay|ok) for)\s+(.+?)\s+({V})\s+(.+)",q,re.I)
    if permission:
        person,verb,obj=permission.groups()
        candidates=[(f,ids) for f,ids in fs if f.verb=="permit:"+FORM[verb.casefold()]
                    and same(f.subject,person) and same(f.obj,obj)]
        denied=[f for f in active(facts) if f.negative and f.verb=="permit:"+FORM[verb.casefold()]
                and same(f.subject,person) and same(f.obj,obj)]
        if denied and candidates: return result(None,[])
        if denied: return result("No",[f.index for f in denied])
        if candidates: return result("Yes",[i for _,ids in candidates for i in ids])
        return result(None,[])
    # Calendar intervals between independently stated events.
    if re.search(r"\b(?:days?|weeks?)\b",q,re.I):
        m=re.search(r"\b(?:between|from)\s+(.+?)\s+(?:and|to|until)\s+(.+)$",q,re.I)
        if m:
            events=[]
            for phrase in m.groups():
                hits=[]
                for f,ids in fs:
                    d=DATE.search(f.obj) or DATE.search(f.subject)
                    if not d: continue
                    rest=(f.subject+" "+f.verb+" "+f.obj).replace(d.group()," ")
                    target=words(phrase)
                    if target and target<=words(rest) and dateval(d.group()):
                        hits.append((dateval(d.group()),ids))
                if len({v for v,_ in hits})!=1: return result(None,[])
                events.append(hits[0])
            (a,ai),(b,bi)=events
            if b<a: return result(None,[])
            n=(b-a).days
            if re.search(r"\bweeks?\b",q,re.I): n=n/7
            return result(n,ai+bi)
    # Sum explicit quantities for a named item across independent sources.
    m=re.fullmatch(r"how (?:many|much) (.+?) (?:in total|altogether|combined)(?:\s+(.+))?",q,re.I)
    if not m:
        m=re.fullmatch(r"(?:what is|what was) the (?:total|sum) (?:number of |amount of )?(.+?)(?:\s+(?:from|for)\s+(.+))?",q,re.I)
    if m:
        item,scope=m.groups()
        hits=[]
        for f,ids in fs:
            n=re.match(rf"({NUMBER})\s+(.+)",f.obj,re.I)
            if not n or not same(n[2],item): continue
            if scope and not words(scope)<=words(f.subject+" "+f.obj): continue
            value=NUM.get(n[1].casefold())
            if value is None: value=float(n[1])
            hits.append((f,value,ids))
        if hits:
            by_subject={}
            for f,v,ids in hits:
                k=key(f.subject)
                if k in by_subject and by_subject[k][0]!=v: return result(None,[])
                by_subject[k]=(v,ids)
            total=sum(v for v,_ in by_subject.values())
            return result(int(total) if total==int(total) else total,[i for _,ids in by_subject.values() for i in ids])
    # Multi-hop: manager/lead of person assigned a task.
    m=re.fullmatch(r"who (?:manages|supervises|leads|is the (?:manager|supervisor|lead) of) (?:the (?:person|worker) (?:assigned|responsible for)\s+(?:to\s+)?)(.+)",q,re.I)
    if m:
        task=m[1]
        assignments=[(f.subject,ids) for f,ids in fs if f.verb in ("assign","lead") and same(f.obj,task)]
        assignments += [(f.obj,ids) for f,ids in fs if f.verb=="receive" and same(f.obj,task)]
        answers=[]
        for person,ids in assignments:
            for f,js in fs:
                if f.verb=="report" and same(f.subject,person): answers.append((f.obj,ids+js))
                if f.verb in ("manage","supervise","lead") and same(f.obj,person): answers.append((f.subject,ids+js))
        return unique(answers)
    m=re.fullmatch(r"who (?:assigned|allocated) (.+?)(?:\s+to\s+(.+))?",q,re.I)
    if m:
        task,person=m.groups()
        return unique([(f.actor,ids) for f,ids in fs if f.verb=="assign" and f.actor
                       and ((same(f.obj,task) and (not person or same(f.subject,person)))
                            or (person and same(f.subject,task) and same(f.obj,person)))])
    m=re.fullmatch(r"who did (.+?) (?:assign|allocate) (.+)",q,re.I)
    if m:
        actor,task=m.groups()
        return unique([(f.subject,ids) for f,ids in fs if f.verb=="assign"
                       and same(f.actor,actor) and same(f.obj,task)])
    m=re.fullmatch(r"who (?:said|says) (.+)",q,re.I)
    if m:
        return unique([(f.subject,ids) for f,ids in fs if f.verb=="say" and same(f.obj,m[1])])
    parsed=query(q)
    if not parsed: return result(None,[])
    kind,verb,fixed,actor=parsed
    answers=[]
    for f,ids in fs:
        if f.verb!=verb: continue
        if kind in ("subject","attribution") and same(f.obj,fixed):
            if kind=="attribution" and not same(f.subject,actor): continue
            answers.append((f.subject,ids))
        elif kind=="object" and same(f.subject,fixed):
            answers.append((f.obj,ids))
    return unique(answers)
