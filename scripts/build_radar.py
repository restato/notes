#!/usr/bin/env python3
"""Daily public metrics; no model inference, no invented historical values."""
import argparse
import concurrent.futures
from datetime import datetime, timezone, timedelta
import json
import os
from pathlib import Path
import re
import urllib.parse
import urllib.request

ROOT=Path(__file__).resolve().parents[1]
KST=timezone(timedelta(hours=9))
ID=re.compile(r"^[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+$")
STABLE=re.compile(r"^v?\d+\.\d+\.\d+$")
HF_LIMIT=20
TRACK_LIMIT=20

def number(v):
    return v if type(v) is int and v>=0 else None

def safe_id(v):
    return isinstance(v,str) and ID.fullmatch(v) and all(p not in (".","..") for p in v.split("/"))

def request(url,github=False):
    headers={"Accept":"application/json","User-Agent":"RestatoLabs-Notes-Radar"}
    if github:
        headers.update({"Accept":"application/vnd.github+json","X-GitHub-Api-Version":"2022-11-28"})
        if os.getenv("GITHUB_TOKEN"):
            headers["Authorization"]="Bearer "+os.environ["GITHUB_TOKEN"]
    with urllib.request.urlopen(urllib.request.Request(url,headers=headers),timeout=30) as r:
        return json.load(r)

def instant(now):
    return now.astimezone(timezone.utc).isoformat(timespec="seconds").replace("+00:00","Z")

def github_release_count(rows,now):
    # Count only stable version tags published within the 30-day interval.
    # If the 100-entry API page does not cover it, the count is unknown.
    if not isinstance(rows,list):
        return None
    floor=now-timedelta(days=30)
    dates=[];seen=set()
    for r in rows:
        if not isinstance(r,dict) or r.get("draft"):continue
        try: t=datetime.fromisoformat(r["published_at"].replace("Z","+00:00"))
        except (KeyError,TypeError,ValueError,AttributeError):continue
        if t.tzinfo is None:continue
        dates.append(t)
        tag=r.get("tag_name")
        if isinstance(tag,str) and STABLE.fullmatch(tag) and not r.get("prerelease") and floor<=t<=now:seen.add(tag.lstrip("v"))
    if len(rows)>=100 and (not dates or min(dates)>floor):return None
    return len(seen)

def collect_repo(p,now):
    repo=p["repo"]
    if not safe_id(repo):raise ValueError("invalid GitHub repository")
    url="https://api.github.com/repos/"+repo
    raw=request(url,True)
    if raw.get("full_name","").lower()!=repo.lower():raise ValueError("repository mismatch")
    stars=number(raw.get("stargazers_count"))
    if stars is None:raise ValueError("missing stars")
    try: release_count=github_release_count(request(url+"/releases?per_page=100",True),now)
    except Exception as e:
        print(repo,"release count unavailable",type(e).__name__,flush=True);release_count=None
    return {"id":repo,"name":p["name"],"stars":stars,"releases30":release_count,"observed_at":instant(now)}

def model_row(raw,now,rank=None):
    id=raw.get("id") or raw.get("modelId")
    if not safe_id(id) or raw.get("private") or raw.get("disabled"):return None
    downloads=number(raw.get("downloads"))
    if downloads is None:return None
    return {"id":id,"downloads30":downloads,"likes":number(raw.get("likes")),"rank":rank,
            "observed_at":instant(now)}

def collect_models(prior,now):
    rows=request("https://huggingface.co/api/models?sort=trendingScore&direction=-1&limit="+str(HF_LIMIT))
    if not isinstance(rows,list) or not rows:raise ValueError("no trending models")
    current={}
    for i,raw in enumerate(rows,1):
        row=model_row(raw,now,i)
        if row:current[row["id"]]=row
    if not current:raise ValueError("no valid model metrics")
    # Continue to observe recent trending models even if they fall out of today's list.
    previous={}
    for snap in reversed(prior[-7:]):
        for row in snap.get("models",[]):
            if row.get("rank") is not None and safe_id(row.get("id")) and row["id"] not in current:
                previous.setdefault(row["id"],None)
    def one(id):
        try:
            raw=request("https://huggingface.co/api/models/"+urllib.parse.quote(id,safe="/"))
            row=model_row(raw,now)
            if row and row["id"]==id:return row
        except Exception as e:print(id,"model unavailable",type(e).__name__,flush=True)
        return None
    with concurrent.futures.ThreadPoolExecutor(max_workers=4) as pool:
        for row in pool.map(one,list(previous)[:TRACK_LIMIT]):
            if row:current[row["id"]]=row
    return list(current.values())

def merge_day(prior,day,github,models,now,github_errors,models_failed):
    old=next((s for s in prior if s.get("date")==day),{})
    # Retain same-day successful samples when a rerun gets throttled. Never
    # carry a previous date's observation forward as today's.
    old_tools={x["id"]:x for x in old.get("tools",[])}
    old_tools.update({x["id"]:x for x in github})
    old_models={x["id"]:x for x in old.get("models",[])}
    if not models_failed:
        # Only today's successful trending response establishes list membership.
        old_models={k:{**v,"rank":None} for k,v in old_models.items()}
        old_models.update({x["id"]:x for x in models})
    sample={"date":day,"checked_at":instant(now),"tools":list(old_tools.values()),"models":list(old_models.values()),
            "github_errors":github_errors,"model_error":models_failed}
    out=[s for s in prior if s.get("date")!=day]+[sample]
    return sorted(out,key=lambda d:d["date"])[-365:]

def collect(watch,history,now):
    prior=history.get("days",[])
    if not isinstance(prior,list):raise ValueError("invalid history")
    github=[];errors=[]
    def one(p):
        try:return p,collect_repo(p,now)
        except Exception as e:print(p["repo"],type(e).__name__,flush=True);return p,None
    with concurrent.futures.ThreadPoolExecutor(max_workers=4) as pool:
        for p,row in pool.map(one,watch["projects"]):
            if row:github.append(row)
            else:errors.append(p["repo"])
    try: models=collect_models([s for s in prior if s["date"]!=now.astimezone(KST).date().isoformat()],now);failed=False
    except Exception as e:print("Hugging Face",type(e).__name__,flush=True);models=[];failed=True
    day=now.astimezone(KST).date().isoformat()
    return {"schema":1,"days":merge_day(prior,day,github,models,now,errors,failed)}

def main():
    p=argparse.ArgumentParser()
    p.add_argument("--out",type=Path,required=True);p.add_argument("--watchlist",type=Path,default=ROOT/"watchlist.json")
    p.add_argument("--skip-if-complete",action="store_true")
    a=p.parse_args()
    history=json.loads(a.out.read_text()) if a.out.exists() else {"schema":1,"days":[]}
    if history.get("schema")!=1:raise ValueError("unknown radar schema")
    watch=json.loads(a.watchlist.read_text())
    now=datetime.now(timezone.utc)
    last=history["days"][-1] if history["days"] else {}
    if (a.skip_if_complete and last.get("date")==now.astimezone(KST).date().isoformat()
        and not last.get("model_error",True) and last.get("models")
        and not last.get("github_errors") and set(x["id"] for x in last.get("tools",[]))==set(p["repo"] for p in watch["projects"])
        and all(x.get("releases30") is not None for x in last.get("tools",[]))):
        print("Daily snapshot already complete; no extra request")
        return
    d=collect(watch,history,now)
    a.out.parent.mkdir(parents=True,exist_ok=True)
    temp=a.out.with_suffix(".tmp")
    temp.write_text(json.dumps(d,ensure_ascii=False,separators=(",",":"))+"\n",encoding="utf-8");temp.replace(a.out)
    last=d["days"][-1]
    print(last["date"],len(last["tools"]),"tools",len(last["models"]),"models","GitHub failures",last["github_errors"],"HF failed",last["model_error"])
if __name__=="__main__":main()
