#!/usr/bin/env python3
"""Build an idempotent source-review queue; this script never fabricates summaries.

Review state records the official release body fingerprint and disposition. A
missing source or transient failure stays pending; only an actual reviewed
release may be marked reviewed/insufficient.
"""
import argparse
from datetime import date, datetime, timezone
import json
from pathlib import Path
import re
from urllib.parse import urlsplit, unquote

ROOT = Path(__file__).resolve().parents[1]
CAT = {"breaking", "config", "performance", "security", "feature", "fix"}
HEX = re.compile(r"[0-9a-f]{64}")


def load(path):
    return json.loads(path.read_text(encoding="utf-8"))


def release_source(url,repo,tag=None):
    if not isinstance(url,str):
        return False
    try:
        u=urlsplit(url)
        path=unquote(u.path)
        prefix="/"+repo+"/"
        if u.scheme!="https" or u.netloc!="github.com" or not path.lower().startswith(prefix.lower()):
            return False
        tail=path[len(prefix):]
        if tag is not None:
            return tail=="releases/tag/"+tag
        return bool(tail.startswith("releases/tag/") or re.fullmatch(r"pull/\d+",tail) or re.fullmatch(r"commit/[0-9a-fA-F]+",tail))
    except ValueError:
        return False


def validate(curated,state):
    if state.get("schema")!=1:
        raise ValueError("unsupported review-state schema")
    date.fromisoformat(state["since"])
    for repo,tags in state.get("reviews",{}).items():
        for tag,meta in tags.items():
            status=meta.get("status")
            if status not in {"reviewed","insufficient"}:
                raise ValueError(f"{repo}/{tag}: invalid disposition")
            timestamp=datetime.fromisoformat(meta["reviewed_at"].replace("Z","+00:00"))
            if timestamp.tzinfo is None or not HEX.fullmatch(str(meta.get("source_hash",""))) or not release_source(meta.get("source"),repo,tag):
                raise ValueError(f"{repo}/{tag}: missing exact release source, date or hash")
            rows=curated.get(repo,{}).get(tag)
            if not isinstance(rows,list) or bool(rows)!=(status=="reviewed"):
                raise ValueError(f"{repo}/{tag}: disposition/content mismatch")
            if status=="insufficient" and not meta.get("reason"):
                raise ValueError(f"{repo}/{tag}: insufficient reason missing")
            for row in rows:
                if row.get("category") not in CAT or not row.get("summary") or not row.get("check") or not release_source(row.get("source"),repo):
                    raise ValueError(f"{repo}/{tag}: incomplete evidence-backed change")


def build_queue(watch,catalog,curated,state):
    validate(curated,state)
    since=state["since"]
    data={p["repo"]:p for p in catalog.get("projects",[])}
    groups=[]
    skipped=[]
    for project in watch["projects"]:
        repo=project["repo"]; p=data.get(repo,{})
        if p.get("status")!="fresh":
            skipped.append({"repo":repo,"status":p.get("status","unavailable")})
            continue
        candidates=[]
        for row in p.get("releases",[]):
            tag=row.get("tag")
            if not tag or row.get("date","")<since or not release_source(row.get("url"),repo,tag):
                continue
            # Manual/previously reviewed changes are retained. A source revision
            # reopens the review only if an earlier fingerprint is available.
            rows=curated.get(repo,{}).get(tag)
            old=state.get("reviews",{}).get(repo,{}).get(tag)
            current=row.get("source_hash")
            if old and current and current!=old.get("source_hash"):
                reason="official_source_changed"
            elif rows is None:
                reason="new_release"
            elif rows==[] and not old:
                reason="confirm_insufficient"
            else:
                continue
            candidates.append({"repo":repo,"name":project["name"],"tag":tag,"date":row["date"],"source":row["url"],"source_hash":current,"reason":reason})
        candidates.sort(key=lambda x:x["date"],reverse=True)
        if candidates:
            groups.append(candidates)
    # Round-robin by tool keeps one fast-release project from starving others.
    pending=[]
    while groups:
        pending.extend(g.pop(0) for g in groups)
        groups=[g for g in groups if g]
    return {"schema":1,"as_of":catalog.get("generated_at"),"since":since,"pending_count":len(pending),"pending":pending,"skipped":skipped}


def main():
    ap=argparse.ArgumentParser()
    ap.add_argument("--catalog",type=Path,default=ROOT/"release-catalog.json")
    ap.add_argument("--watchlist",type=Path,default=ROOT/"watchlist.json")
    ap.add_argument("--curated",type=Path,default=ROOT/"release-curated.json")
    ap.add_argument("--state",type=Path,default=ROOT/"release-review-state.json")
    ap.add_argument("--out",type=Path,default=ROOT/"release-review-queue.json")
    args=ap.parse_args()
    queue=build_queue(load(args.watchlist),load(args.catalog),load(args.curated),load(args.state))
    args.out.write_text(json.dumps(queue,ensure_ascii=False,indent=2)+"\n",encoding="utf-8")
    print(f"release review: {queue['pending_count']} pending, {len(queue['skipped'])} unavailable/stale projects")


if __name__=="__main__":
    main()
