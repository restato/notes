#!/usr/bin/env python3
"""Collect official release tags, dates and source URLs only."""
import argparse
import concurrent.futures
from datetime import datetime, timezone
import json
import os
from pathlib import Path
import re
import urllib.request

ROOT = Path(__file__).resolve().parent.parent
TAG = re.compile(r"^v?(\d+)\.(\d+)\.(\d+)$")
RC_TAG = re.compile(r"^v?(\d+)\.(\d+)\.(\d+)(?:-?rc[.\-]?\d+)$",re.I)
REPO = re.compile(r"^[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+$")
def utc_now():
    return datetime.now(timezone.utc).isoformat(timespec="seconds").replace("+00:00", "Z")


def version(tag):
    m = TAG.fullmatch(str(tag))
    return tuple(map(int, m.groups())) if m else None


def metadata(row):
    return {k: row[k] for k in ("tag","date","url","reference") if k in row}


def parse_releases(raw, repo):
    """Use the active tag format; exclude prereleases and multi-package tags."""
    result, refs = {}, {}
    for r in raw:
        if not isinstance(r,dict) or r.get("draft"):
            continue
        tag = r.get("tag_name")
        v = version(tag)
        candidate = RC_TAG.fullmatch(str(tag))
        if r.get("prerelease") and not candidate:
            continue
        if not v and not candidate:
            continue
        date = r.get("published_at")
        if not date or not isinstance(date,str):
            continue
        url = f"https://github.com/{repo}/releases/tag/{tag}"
        item = {"tag":tag,"date":date[:10],"url":url}
        if candidate:
            item["reference"] = True
            refs[tag] = item
        elif not r.get("prerelease") and (v not in result or item["date"] > result[v]["date"]):
            result[v]=item
    if not result:
        return [],[]
    # Some projects have switched from calendar tags to SemVer (Hermes).
    # Keep one comparable scheme chosen by most recently published stable tag.
    most_recent = max(result, key=lambda v: result[v]["date"])
    current = lambda v: (v[0] >= 2000) == (most_recent[0] >= 2000)
    stable = [result[k] for k in sorted(result) if current(k)]
    reference = [item for tag,item in refs.items() if current(tuple(map(int,RC_TAG.fullmatch(tag).groups()))) and tuple(map(int, RC_TAG.fullmatch(tag).groups())) not in result]
    return stable,reference


def fetch(project, raw_dir=None):
    repo = project["repo"]
    if not REPO.fullmatch(repo):
        raise ValueError("invalid repository name")
    if raw_dir:
        data = json.loads((raw_dir / (project["name"].replace(" ","-")+".json")).read_text(encoding="utf-8"))
    else:
        url = f"https://api.github.com/repos/{repo}/releases?per_page=100"
        headers = {"Accept":"application/vnd.github+json","User-Agent":"RestatoLabs-Notes-ReleaseCatalog","X-GitHub-Api-Version":"2022-11-28"}
        token = os.environ.get("GITHUB_TOKEN")
        if token:
            headers["Authorization"] = f"Bearer {token}"
        request = urllib.request.Request(url, headers=headers)
        with urllib.request.urlopen(request, timeout=45) as response:
            data = json.load(response)
    if not isinstance(data,list):
        raise ValueError("unexpected release response")
    releases, reference = parse_releases(data,repo)
    if not releases:
        raise ValueError("no matching stable release tags")
    return releases,reference,len(data)


def build(projects, previous, raw_dir=None):
    old = {p["repo"]:p for p in previous.get("projects",[]) if isinstance(p,dict) and "repo" in p}
    def one(p):
        base = {k:p[k] for k in ("name","repo","desc")}
        try:
            releases, reference, count = fetch(p,raw_dir)
            # Preserve previously collected stable versions for comparison even
            # when the newest GitHub API page no longer includes them.
            active_format = version(releases[-1]["tag"])[0] >= 2000
            prior = old.get(p["repo"],{})
            merged = {version(r["tag"]):metadata(r) for r in prior.get("releases",[]) if version(r.get("tag")) and (version(r["tag"])[0]>=2000)==active_format}
            merged.update({version(r["tag"]):r for r in releases})
            releases = [merged[k] for k in sorted(merged)][-300:]
            refmap = {r["tag"]:metadata(r) for r in prior.get("reference_releases",[]) if RC_TAG.fullmatch(str(r.get("tag"))) and (int(RC_TAG.fullmatch(r["tag"])[1])>=2000)==active_format}
            refmap.update({r["tag"]:r for r in reference})
            reference = [r for r in refmap.values() if tuple(map(int,RC_TAG.fullmatch(r["tag"]).groups())) not in merged]
            return {**base,"status":"fresh","checked_at":utc_now(),"scanned":count,"releases":releases,"reference_releases":reference}
        except Exception as e:
            # A failed API must not suddenly erase historical data or claim freshness.
            print(f"{p['name']}: {type(e).__name__}; prior snapshot retained",flush=True)
            prior = old.get(p["repo"],{})
            rows = [metadata(r) for r in prior.get("releases",[])]
            return {**base,"status":"stale" if rows else "unavailable","checked_at":prior.get("checked_at"),"scanned":prior.get("scanned",0),"releases":rows,"reference_releases":[metadata(r) for r in prior.get("reference_releases",[])]}
    with concurrent.futures.ThreadPoolExecutor(max_workers=4) as pool:
        result = list(pool.map(one,projects))
    return {"schema":1,"generated_at":utc_now(),"projects":result}


def main():
    ap=argparse.ArgumentParser()
    ap.add_argument("--raw-dir",type=Path,help="bootstrap from fetched API fixtures (not published)")
    ap.add_argument("--out",type=Path,default=ROOT/"release-catalog.json")
    args=ap.parse_args()
    prior=json.loads(args.out.read_text()) if args.out.exists() else {}
    projects=json.loads((ROOT/"watchlist.json").read_text())["projects"]
    catalog=build(projects,prior,args.raw_dir)
    if not any(p["releases"] for p in catalog["projects"]):
        raise SystemExit("릴리스 데이터가 전혀 없습니다.")
    tmp=args.out.with_suffix(".tmp")
    tmp.write_text(json.dumps(catalog,ensure_ascii=False,separators=(",",":"))+"\n",encoding="utf-8")
    tmp.replace(args.out)
    for p in catalog["projects"]:
        print(p["name"],p["status"],len(p["releases"]),"개")


if __name__ == "__main__":
    main()
