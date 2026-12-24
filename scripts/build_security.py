#!/usr/bin/env python3
"""Read public GitHub repository advisories; no private advisories or exploit text."""
from __future__ import annotations

import argparse
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
import json
from pathlib import Path
import re
import tempfile
from urllib.error import HTTPError
from urllib.parse import parse_qs, urlencode, urlsplit
from urllib.request import HTTPRedirectHandler, Request, build_opener

ROOT = Path(__file__).resolve().parent.parent
REPO_RE = re.compile(r"^[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+$")
GHSA_RE = re.compile(r"^GHSA-[0-9A-Za-z]{4}-[0-9A-Za-z]{4}-[0-9A-Za-z]{4}$")
CVE_RE = re.compile(r"^CVE-\d{4}-\d{4,}$")
SEVERITIES = {"critical", "high", "medium", "moderate", "low", "unknown"}
MAX_PAGES = 20
PER_PAGE = 100
API = "https://api.github.com"
DOCS = "https://docs.github.com/en/rest/security-advisories/repository-advisories"


class PartialSnapshot(Exception):
    def __init__(self, rows, cause):
        self.rows = rows
        self.cause = cause
        super().__init__("partial advisory snapshot")


class GitHubRedirect(HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        u = urlsplit(newurl)
        if u.scheme != "https" or u.netloc != "api.github.com":
            raise HTTPError(req.full_url, code, "Unexpected redirect", headers, fp)
        return super().redirect_request(req, fp, code, msg, headers, newurl)


def clean(value, limit=160):
    # Preserve concise official metadata only; strip newlines and controls.
    if not isinstance(value, str):
        return None
    value = " ".join(value.split())
    return value[:limit] or None


def utc_now():
    return datetime.now(timezone.utc).isoformat()


def date_field(value):
    if not isinstance(value, str):
        return None
    try:
        t = datetime.fromisoformat(value.replace("Z", "+00:00"))
        return t.astimezone(timezone.utc).isoformat() if t.tzinfo else None
    except ValueError:
        return None


def version_field(value):
    if not isinstance(value, str) or len(value) > 2048:
        return None
    return clean(value, 2048)


def fixed_field(value):
    value = version_field(value)
    # Official range/version is opaque, not evaluated. Null/free text cannot
    # establish a patch (e.g., "not yet", "none", "n/a").
    if not value or not re.match(r"^[~^<>=!vV* ]*\d", value):
        return None
    return value


def normalize(repo, item):
    if not isinstance(item, dict):
        return None
    # Even with authenticated GitHub Actions, never output drafts/private data.
    if item.get("state") != "published" or item.get("withdrawn_at"):
        return None
    gid = item.get("ghsa_id")
    published = date_field(item.get("published_at"))
    if not isinstance(gid, str) or not GHSA_RE.fullmatch(gid) or not published:
        return None
    cve = item.get("cve_id")
    severity = item.get("severity") or "unknown"
    severity = severity if isinstance(severity, str) and severity in SEVERITIES else "unknown"
    if severity == "moderate":
        severity = "medium"
    cvss = (item.get("cvss") or {}).get("score") if isinstance(item.get("cvss"), dict) else None
    if not isinstance(cvss, (int, float)) or isinstance(cvss, bool) or not (0 <= cvss <= 10):
        cvss = None
    # Display only exact official package/range/fix tuples. Repository may cover
    # companion packages/products, so never imply they all affect its main tool.
    affected = []
    for v in item.get("vulnerabilities") or []:
        if not isinstance(v, dict):
            continue
        package = v.get("package")
        package = package if isinstance(package, dict) else {}
        metadata = {
            "ecosystem": clean(package.get("ecosystem"), 60),
            "package": clean(package.get("name"), 140),
            "range": version_field(v.get("vulnerable_version_range")),
            "fixed": fixed_field(v.get("patched_versions")),
        }
        if metadata not in affected:
            affected.append(metadata)
    # Avoid rendering even the upstream summary/description: titles can embed
    # exploit mechanics. IDs + affected versions + patch and linked official
    # advisory are sufficient for this defensive tracker.
    categories = []
    for cwe in item.get("cwes") or []:
        if not isinstance(cwe, dict):
            continue
        cwe_id, label = cwe.get("cwe_id"), clean(cwe.get("name"), 110)
        if isinstance(cwe_id, str) and re.fullmatch(r"CWE-\d+", cwe_id):
            c = {"id": cwe_id, "name": label}
            if c not in categories:
                categories.append(c)
    count = sum(v["fixed"] is not None for v in affected)
    return {
        "id": gid,
        "cve": cve if isinstance(cve, str) and CVE_RE.fullmatch(cve) else None,
        "severity": severity,
        "score": cvss,
        "published": published,
        "updated": date_field(item.get("updated_at")),
        "affected": affected,
        "categories": categories,
        "patch": "reported" if affected and count == len(affected) else ("partial" if count else "unknown"),
        "url": f"https://github.com/{repo}/security/advisories/{gid}",
    }


def next_cursor(repo, link):
    match = re.search(r'<([^>]+)>;\s*rel="next"', link)
    if not match:
        return None
    u = urlsplit(match.group(1))
    if u.scheme != "https" or u.netloc != "api.github.com" or (u.path.lower() != f"/repos/{repo}/security-advisories".lower() and not re.fullmatch(r"/repositories/\d+/security-advisories", u.path)):
        raise ValueError("unexpected advisory pagination link")
    cursor = parse_qs(u.query).get("after")
    if not cursor or len(cursor) != 1 or not cursor[0] or len(cursor[0]) > 2048:
        raise ValueError("missing advisory pagination cursor")
    return cursor[0]


def fetch_page(repo, cursor):
    query = {"state": "published", "sort": "published", "direction": "desc", "per_page": PER_PAGE}
    if cursor is not None:
        query["after"] = cursor
    url = f"{API}/repos/{repo}/security-advisories?{urlencode(query)}" 
    headers = {
        "Accept": "application/vnd.github+json",
        "X-GitHub-Api-Version": "2022-11-28",
        "User-Agent": "RestatoLabsNotes/1.0 (public advisory snapshots)",
    }
    # Public project endpoint is anonymous; do not use Actions tokens.
    with build_opener(GitHubRedirect()).open(Request(url, headers=headers), timeout=25) as r:
        data = json.loads(r.read(24_000_001))
        more = next_cursor(repo, r.headers.get("Link", ""))
    if not isinstance(data, list) or len(data) > PER_PAGE:
        raise ValueError("invalid repository advisory response")
    return data, more


def fetch_repo(project, page_reader=fetch_page):
    repo = project["repo"]
    if not REPO_RE.fullmatch(repo) or any(p in {".", ".."} for p in repo.split("/")):
        raise ValueError("invalid repository")
    rows = {}
    cursor, seen = None, set()
    sort = lambda x: sorted(x.values(), key=lambda a: (a["published"], a["id"]), reverse=True)
    try:
        for _ in range(MAX_PAGES):
            data, more = page_reader(repo, cursor)
            observed = {}
            for item in data:
                if not isinstance(item, dict):
                    raise ValueError("unexpected repository advisory item")
                advisory = normalize(repo, item)
                if advisory:
                    observed[advisory["id"]] = advisory
                elif item.get("state") == "published" and not item.get("withdrawn_at"):
                    raise ValueError("invalid public advisory metadata")
            # Accept page only once validated; partial must consist solely
            # of complete, observed preceding pages.
            rows.update(observed)
            if not more:
                return sort(rows)
            if not data or more in seen:
                raise ValueError("empty or repeated advisory page")
            seen.add(more)
            cursor = more
        raise ValueError("pagination limit exceeded")
    except Exception as e:
        if rows:
            raise PartialSnapshot(sort(rows), e) from e
        raise


def update(projects, old, reader=fetch_repo, now=utc_now):
    checked_at = now()
    prior = {r.get("repo"): r for r in old.get("projects", []) if isinstance(r, dict)} if old.get("schema") == 1 else {}

    def one(p):
        repo = p["repo"]
        base = {"repo": repo, "name": p["name"], "source": f"https://github.com/{repo}/security/advisories"}
        try:
            return {**base, "status": "fresh", "complete": True, "checked_at": now(), "advisories": reader(p)}
        except Exception as e:
            partial = isinstance(e, PartialSnapshot)
            cause = e.cause if partial else e
            # Never publish raw request errors; known code only.
            error = f"HTTP {cause.code}" if isinstance(cause, HTTPError) else type(cause).__name__
            old_project = prior.get(repo, {})
            prior_complete = old_project.get("checked_at") and old_project.get("complete", old_project.get("status") in {"fresh","stale"})
            if partial and not prior_complete:
                print(f"{repo}: {error}; observed partial snapshot", flush=True)
                return {**base, "status": "partial", "checked_at": now(), "complete": False, "error": error,
                        "advisories": e.rows}
            preserved = "stale" if prior_complete else ("partial" if old_project.get("checked_at") else "unavailable")
            print(f"{repo}: {error}; prior snapshot retained", flush=True)
            return {**base, "status": preserved, "checked_at": old_project.get("checked_at"),
                    "complete": bool(prior_complete), "error": error, "advisories": old_project.get("advisories", [])}

    with ThreadPoolExecutor(max_workers=4) as pool:
        results = list(pool.map(one, projects))
    return {"schema": 1, "attempted_at": checked_at, "source": DOCS, "projects": results}


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--out", type=Path, required=True)
    parser.add_argument("--watchlist", type=Path, default=ROOT / "watchlist.json")
    args = parser.parse_args()
    projects = json.loads(args.watchlist.read_text(encoding="utf-8"))["projects"]
    old = json.loads(args.out.read_text(encoding="utf-8")) if args.out.exists() else {}
    result = update(projects, old)
    args.out.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.NamedTemporaryFile("w", encoding="utf-8", dir=args.out.parent, delete=False) as f:
        json.dump(result, f, ensure_ascii=False, separators=(",", ":"))
        f.write("\n")
    Path(f.name).replace(args.out)
    for p in result["projects"]:
        print(p["repo"], p["status"], len(p["advisories"]), flush=True)


if __name__ == "__main__":
    main()
