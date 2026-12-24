#!/usr/bin/env python3
"""Collect model lifecycle dates from official public documentation; no model inference."""
import argparse
import concurrent.futures
import datetime as dt
import hashlib
import html
from html.parser import HTMLParser
import json
from pathlib import Path
import re
from urllib.request import Request, urlopen

ROOT = Path(__file__).resolve().parent
SOURCES = {
    "openai": ("OpenAI", "OpenAI API", "https://developers.openai.com/api/docs/deprecations", "https://developers.openai.com/api/docs/deprecations.md"),
    "anthropic": ("Anthropic", "Anthropic 운영 API (Bedrock·Google 관리형 제외)", "https://platform.claude.com/docs/en/about-claude/model-deprecations", "https://platform.claude.com/docs/en/about-claude/model-deprecations.md"),
    "google-cloud": ("Google Cloud", "Gemini platform (구 Vertex AI) 관리형 모델", "https://docs.cloud.google.com/gemini/platform/models/model-versions?hl=en", "https://docs.cloud.google.com/gemini/platform/models/model-versions?hl=en"),
    "google-open": ("Google Cloud", "Gemini platform의 오픈 모델 MaaS", "https://docs.cloud.google.com/gemini/platform/models/deprecations/open-models?hl=en", "https://docs.cloud.google.com/gemini/platform/models/deprecations/open-models?hl=en"),
    "aws": ("AWS", "Amazon Bedrock (2026-09-07 이전 출시 모델)", "https://docs.aws.amazon.com/bedrock/latest/userguide/model-lifecycle-legacy.html", "https://docs.aws.amazon.com/en_en/bedrock/latest/userguide/model-lifecycle-legacy.md"),
}
MODEL = re.compile(r"[\w][\w.:@/-]{0,179}", re.ASCII)
DATE = re.compile(r"(?i)(?:\d{4}-\d{2}-\d{2}|[a-z]{3,9}\s+\d{1,2},\s+\d{4})")
REGION = re.compile(r"(?:[a-z]{2,5}-)+[a-z]+-\d+")
SEP = re.compile(r"^:?-{2,}:?$")

def clean(v):
    v = re.sub(r"<[^>]+>", "", str(v))
    v = re.sub(r"\[([^\]]+)\]\([^)]*\)", r"\1", v)
    return " ".join(html.unescape(v.replace("`","").replace("**","")).split())

def date_info(v):
    raw = clean(v)
    m = DATE.search(raw)
    if not m:
        return None, "unknown"
    value = m.group()
    for fmt in ("%Y-%m-%d", "%B %d, %Y", "%b %d, %Y"):
        try:
            day = dt.datetime.strptime(value, fmt).date().isoformat()
            break
        except ValueError:
            pass
    else:
        return None, "unknown"
    tail = (raw[:m.start()] + " " + raw[m.end():]).strip().lower()
    if not tail:
        return day,"exact"
    if re.fullmatch(r"(?:not sooner than|no sooner than|or later|earliest estimate|at least|on or after)", tail):
        return day,"not_before"
    return None,"unknown"

def datestring(v):
    day, kind = date_info(v)
    return day if kind == "exact" else None

def markdown_tables(md):
    stack = {}
    lines = md.splitlines()
    i = 0
    while i < len(lines):
        line = lines[i].strip()
        head = re.match(r"^(#{1,6})\s+(.+)$", line)
        if head:
            n = len(head.group(1))
            stack = {k:v for k,v in stack.items() if k<n}
            stack[n] = head.group(2)
        if line.startswith("|") and i+1 < len(lines):
            cells = lambda l: [c.strip() for c in l.strip().strip("|").split("|")]
            headers=cells(line)
            sep=cells(lines[i+1])
            if len(headers)==len(sep) and all(SEP.fullmatch(c) for c in sep):
                rows=[]
                i+=2
                while i<len(lines) and lines[i].lstrip().startswith("|"):
                    row=cells(lines[i])
                    if len(row)!=len(headers):
                        raise ValueError("malformed table")
                    rows.append(row)
                    i+=1
                yield " / ".join(stack.values()),[clean(x).lower() for x in headers],rows
                continue
        i+=1

class TableParser(HTMLParser):
    """Read HTML table cells; preserve rowspan values and heading ancestry."""
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.tables=[]; self.table=self.row=self.cell=self.heading=None; self.stack={}; self.depth=0; self.sup=0
    def handle_starttag(self,tag,attrs):
        if re.fullmatch("h[1-6]",tag):
            self.heading=(int(tag[1]),[])
        if tag=="table":
            self.depth+=1
            if self.depth==1:self.table=[]
        if self.depth!=1:return
        if tag=="sup":self.sup+=1
        if tag=="tr":self.row=[]
        if tag in ("th","td") and self.row is not None:
            a=dict(attrs)
            self.cell=[[],int(a.get("rowspan","1")),int(a.get("colspan","1"))]
        if tag in ("br","p","li") and self.cell is not None:self.cell[0].append(" ")
    def handle_data(self,content):
        if self.heading is not None:self.heading[1].append(content)
        if self.cell is not None and not self.sup:self.cell[0].append(content)
    def handle_endtag(self,tag):
        if re.fullmatch("h[1-6]",tag) and self.heading:
            n,c=self.heading; self.heading=None
            self.stack={k:v for k,v in self.stack.items() if k<n}
            self.stack[n]=" ".join("".join(c).split())
        if tag=="table":
            if self.depth==1 and self.table:
                self.tables.append((" / ".join(self.stack.values()), self.table))
                self.table=self.row=self.cell=None
            self.depth=max(0,self.depth-1)
        if self.depth!=1:return
        if tag=="sup":self.sup=max(0,self.sup-1)
        if tag in ("td","th") and self.cell is not None:
            content,rowspan,colspan=self.cell; self.cell=None
            self.row.append((" ".join("".join(content).split()),rowspan,colspan))
        elif tag=="tr" and self.row is not None:
            self.table.append(self.row); self.row=None

def html_tables(doc):
    p=TableParser();p.feed(doc)
    for scope,t in p.tables:
        expanded=[]; spans={}
        for tr in t:
            row=[]; i=0
            def carry():
                nonlocal i
                while i in spans:
                    val,count=spans[i];row.append(val)
                    if count==1:spans.pop(i)
                    else:spans[i]=(val,count-1)
                    i+=1
            carry()
            for val,rs,cs in tr:
                for _ in range(min(cs,50)):
                    carry();row.append(val)
                    if rs>1:spans[i]=(val,rs-1)
                    i+=1
            carry();expanded.append(row)
        if len(expanded)>1:
            yield scope,[x.lower().strip() for x in expanded[0]],expanded[1:]

def row(model, raw_deadline, state, notice=None, replacement=None, regions=None, url=None):
    model=clean(model)
    if not MODEL.fullmatch(model):
        raise ValueError("unexpected model identifier")
    day,kind=date_info(raw_deadline)
    if kind=="unknown" and DATE.search(clean(raw_deadline)):
        # Unknown qualifiers are retained verbatim as date label, never counted as deadline.
        state = state if state in ("active","retired") else "announced"
    return {"model":model,"deadline":day,"date_kind":kind,"date_label":clean(raw_deadline)[:120],
            "state":state,"notice":datestring(notice or ""), "replacement":clean(replacement or "")[:220] or None,
            "regions":regions or [], "source_url":url}

def model_tokens(value):
    without=re.sub(r"<a[^>]*>\s*</a>","",value).strip()
    if not without.startswith("`"):return []
    return [v for v in re.findall(r"`([^`]+)`",without) if MODEL.fullmatch(v)]

def openai(doc):
    out=[]; seen_sections=set()
    for scope,headers,rows in markdown_tables(doc):
        if headers[:2] not in (["shutdown date","affected model"], ["shutdown date","affected model or feature"]):continue
        upcoming="Upcoming deprecations" in scope
        past="Past deprecations" in scope
        if not(upcoming or past):continue
        seen_sections.add("upcoming" if upcoming else "past")
        if len(headers) not in (4,5):raise ValueError("unexpected OpenAI columns")
        for cols in rows:
            date,models=cols[:2]
            # Explicit model ID rows only. Feature/endpoint deprecations do not
            # mean that a referenced model is retired.
            tokens=model_tokens(models)
            if not tokens:continue
            if upcoming and clean(cols[2]).lower()!="deprecated":
                raise ValueError("unexpected upcoming status")
            anchor=re.search(r'<a id="([\w-]+)"',models)
            url=SOURCES["openai"][2]+"#"+(anchor.group(1) if anchor else ("upcoming-deprecations" if upcoming else "past-deprecations"))
            for model in tokens:
                record=row(model,date,"announced" if upcoming else "retired",cols[-1],cols[-2],url=url)
                context=re.search(r"\((base GPT models|Codex models)\)",models)
                if context:record["context"]=context.group(1)
                out.append(record)
    if seen_sections!={"upcoming","past"} or not out:raise ValueError("OpenAI required tables missing")
    return out

def anthropic(doc):
    models={}; hist=[]
    for scope,headers,rows in markdown_tables(doc):
        if headers[:2]==["api model name","current state"]:
            if len(headers)!=4:raise ValueError("unexpected Anthropic status table")
            for model,state,notice,date in map(lambda r:[clean(v) for v in r],rows):
                if state.lower() not in ("active","legacy","deprecated","retired"):raise ValueError("unexpected Anthropic state")
                models[model]=row(model,date,{"deprecated":"announced"}.get(state.lower(),state.lower()),notice,url=SOURCES["anthropic"][2]+"#model-status")
        elif headers==["retirement date","deprecated model","recommended replacement"] and "Deprecation history" in scope:
            date=DATE.search(scope)
            for retirement,model,replacement in rows:
                model=clean(model)
                # History includes older announcements; exact date alone is not proof of shutdown.
                r=row(model,retirement,"announced",date.group() if date else "",replacement,url=SOURCES["anthropic"][2]+"#deprecation-history")
                hist.append(r)
    if not models or not hist:raise ValueError("Anthropic status/history missing")
    for r in hist:
        old=models.get(r["model"])
        if not old:models[r["model"]]=r
        elif old["deadline"]==r["deadline"] and old["date_kind"]==r["date_kind"]:
            old["replacement"]=r["replacement"];old["source_url"]=r["source_url"]
    return list(models.values())

def google(doc,open_models=False):
    out=[]; recognized=0
    for scope,headers,rows in html_tables(doc):
        if not ("model id" in headers and "retirement date" in headers):continue
        if open_models and "deprecation date" not in headers:continue
        if not open_models and "release date" not in headers:continue
        recognized+=1
        for cells in rows:
            if len(cells)!=len(headers):raise ValueError("Google row length changed")
            c=dict(zip(headers,cells))
            model=re.sub(r"[ *†‡]+$","",c["model id"]).strip().split()[0]
            deadline=c["retirement date"]
            day,kind=date_info(deadline)
            state="retired" if "retired models" in scope.lower() else ("announced" if kind=="exact" else "active")
            if open_models:state="announced"
            replacement=c.get("replacement model id",c.get("recommended upgrade",c.get("self-deploy alternative")))
            out.append(row(model,deadline,state,c.get("deprecation date"),replacement,
                           url=SOURCES["google-open" if open_models else "google-cloud"][2]))
    if not recognized or not out:raise ValueError("Google lifecycle tables missing")
    return out

def aws(doc):
    """The official Markdown version uses nested bullets, including region-specific
    timelines for a model. Never spread one region's date to another."""
    section=None; model=None; pending=None; out=[]; num_models=0
    def emit(p):
        if not p:return
        if not model or not p.get("regions") or not p.get("deadline"):raise ValueError("incomplete Bedrock region timeline")
        regs=[x.strip() for x in p["regions"].split(",")]
        if not all(REGION.fullmatch(x) for x in regs):raise ValueError("Bedrock region format changed")
        # Some entries contain two IDs with API-specific qualifiers; both are
        # model IDs in the same source row, retain only exact named IDs.
        for item in model.split(","):
            token=re.sub(r"\s+\([^)]*\)$","",item.strip())
            out.append(row(token,p["deadline"],section,p.get("notice"),regions=regs,url=SOURCES["aws"][2]))
    for line in doc.splitlines():
        l=line.strip()
        if "Models with a scheduled EOL date" in l:
            emit(pending);pending=None;section="announced";model=None;continue
        if "Models that have reached EOL" in l:
            emit(pending);pending=None;section="retired";model=None;continue
        if not section:continue
        if l.startswith("## ") or l.startswith("**Customized Models"):
            emit(pending);pending=None;section=None;break
        m=re.match(r"^- \*\*Model ID:\*\* (.+)$",l)
        if m:
            emit(pending);pending=None;model=m.group(1).strip();num_models+=1;continue
        m=re.match(r"^- \*\*Regions:\*\* (.+)$",l)
        if m:
            emit(pending)
            parts=re.split(r"\s+/\s+\*\*",m.group(1))
            pending={"regions":parts[0]}
            for part in parts[1:]:
                if part.startswith("Legacy date:** "):pending["notice"]=part.split("** ",1)[1]
                if part.startswith("EOL date:** "):pending["deadline"]=part.split("** ",1)[1]
            continue
        m=re.match(r"^- \*\*(Legacy date|EOL date):\*\* (.+)$",l)
        if m and pending is not None:
            pending["notice" if m.group(1)=="Legacy date" else "deadline"]=m.group(2)
    emit(pending)
    if not num_models or not out:raise ValueError("Bedrock model lifecycle list missing")
    return out

PARSERS={"openai":openai,"anthropic":anthropic,"google-cloud":google,"google-open":lambda d:google(d,True),"aws":aws}

def normalize(rows):
    # Keep the exact source date distinct from estimates; prefer current
    # exact shutdown evidence for duplicates with only an older minimum date.
    exact={(r["model"],tuple(r["regions"])) for r in rows if r["date_kind"]=="exact"}
    result={}
    for r in rows:
        scope=(r["model"],tuple(sorted(r["regions"])))
        if r["date_kind"]=="not_before" and scope in exact:continue
        key=(scope,r["deadline"],r["date_kind"],r.get("context"))
        old=result.get(key)
        if not old or (old["state"]!="retired" and r["state"]=="retired"):result[key]=r
    if len(result)>4000:raise ValueError("too many unexpected rows")
    return sorted(result.values(),key=lambda r:(r["deadline"] or "9999",r["model"],r["regions"]))

def fetch(url):
    req=Request(url,headers={"User-Agent":"RestatoLabs lifecycle tracker/1.0; https://notes.restatolabs.com"})
    with urlopen(req,timeout=20) as response:
        if response.status!=200:raise ValueError("non-200 official response")
        data=response.read(6_000_001)
        if len(data)>6_000_000:raise ValueError("response too large")
        return data.decode("utf-8")

def utcnow():
    return dt.datetime.now(dt.timezone.utc).isoformat(timespec="seconds")

def collect(old,seed,reader=fetch,now=None):
    now=now or utcnow()
    prior={s["id"]:s for s in old.get("sources",[]) if isinstance(s,dict) and s.get("id") in SOURCES}
    fallback={s["id"]:s for s in seed.get("sources",[])}
    def one(id):
        provider,scope,url,input_url=SOURCES[id]
        base={"id":id,"provider":provider,"scope":scope,"url":url,"attempted_at":now}
        try:
            content=reader(input_url)
            rows=normalize(PARSERS[id](content))
            if not rows:raise ValueError("no validated rows")
            return {**base,"checked_at":now,"error":None,"coverage":"official_table","rows":rows,
                    "sha256":hashlib.sha256(content.encode()).hexdigest()}
        except Exception as e:
            previous=prior.get(id) or {}
            if not previous.get("rows"):previous=fallback.get(id) or previous
            return {**base,"checked_at":previous.get("checked_at"),"error":str(type(e).__name__),
                    "coverage":previous.get("coverage","unavailable"),"rows":previous.get("rows",[]),
                    "sha256":previous.get("sha256")}
    with concurrent.futures.ThreadPoolExecutor(max_workers=5) as pool:
        sources=list(pool.map(one,SOURCES))
    return {"schema":1,"generated_at":now,"sources":sources}

def main():
    parser=argparse.ArgumentParser()
    parser.add_argument("--out",type=Path,required=True)
    args=parser.parse_args()
    old=json.loads(args.out.read_text()) if args.out.exists() else {}
    if old.get("schema")!=1:old={}
    seed_path=ROOT/"deprecation_seed.json"
    seed=json.loads(seed_path.read_text()) if seed_path.exists() else {}
    result=collect(old,seed)
    args.out.parent.mkdir(parents=True,exist_ok=True)
    temp=args.out.with_suffix(".tmp")
    temp.write_text(json.dumps(result,ensure_ascii=False,separators=(",",":"))+"\n")
    temp.replace(args.out)
    for source in result["sources"]:
        print(source["id"],source["coverage"],len(source["rows"]),source["error"] or "ok")
if __name__=="__main__":main()
