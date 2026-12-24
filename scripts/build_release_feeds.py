#!/usr/bin/env python3
"""Generate RSS 2.0 subscriptions from the site's release catalog + curated notes."""
import argparse
from datetime import date, datetime, time, timezone
from email.utils import format_datetime
from html import escape
import json
from pathlib import Path
import re
from urllib.parse import quote, urlsplit, unquote, urlencode
import xml.etree.ElementTree as ET

ROOT = Path(__file__).resolve().parents[1]
BASE = "https://notes.restatolabs.com"
ATOM = "http://www.w3.org/2005/Atom"
ET.register_namespace("atom", ATOM)
PART = re.compile(r"^[A-Za-z0-9_.-]+$")


def repo_path(repo):
    parts = repo.split("/") if isinstance(repo, str) else []
    if len(parts) != 2 or any(not PART.fullmatch(p) or p in {".", ".."} for p in parts):
        raise ValueError(f"지원하지 않는 저장소 이름: {repo}")
    return "/".join(p.lower() for p in parts)


def feed_path(repo=None):
    return "rss/releases/" + (repo_path(repo) if repo is not None else "all") + ".xml"


def official_url(raw, repo, tag=None):
    """Only allow HTTPS links to the official watched repository."""
    if not isinstance(raw, str):
        return None
    try:
        url = urlsplit(raw)
        path = unquote(url.path)
        prefix = "/" + repo + "/"
        if (url.scheme != "https" or url.netloc != "github.com" or
                not path.lower().startswith(prefix.lower())):
            return None
        relative = path[len(prefix):]
        if tag is not None and relative != "releases/tag/" + tag:
            return None
        if tag is None and not (relative.startswith("releases/tag/") or
                               re.fullmatch(r"pull/\d+", relative) or
                               re.fullmatch(r"commit/[a-fA-F0-9]+", relative)):
            return None
        return raw
    except ValueError:
        return None


def release_url(repo, tag):
    # Stable official link; never infer or invent a release tag (input catalog supplies it).
    return f"https://github.com/{repo}/releases/tag/{quote(tag, safe='')}"


def collect_items(watchlist, catalog, curated, review_state=None):
    review_state = review_state or {}
    snapshots = {p["repo"].lower(): p for p in catalog.get("projects", [])}
    by_repo = {}
    for project in watchlist["projects"]:
        repo = project["repo"]
        key = repo_path(repo)
        if key in by_repo:
            raise ValueError(f"중복 저장소: {repo}")
        name = project["name"]
        snapshot = snapshots.get(key, {})
        releases = {}
        for row in snapshot.get("releases", []):
            tag = row.get("tag")
            if not isinstance(tag, str) or not tag.strip() or row.get("reference"):
                continue
            try:
                published = date.fromisoformat(row["date"])
                if published.isoformat() != row["date"]:
                    continue
            except (KeyError, TypeError, ValueError):
                continue
            official = official_url(row.get("url"), repo, tag)
            if not official:
                official = release_url(repo, tag)
            notes = []
            for note in curated.get(repo, {}).get(tag, []):
                if not isinstance(note, dict) or not isinstance(note.get("summary"), str):
                    continue
                source = official_url(note.get("source"), repo)
                if not source:
                    continue
                text = escape(note["summary"].strip())
                if not text:
                    continue
                check = note.get("check", "")
                check_html = "<br>검증 제안: " + escape(check.strip()) if isinstance(check, str) and check.strip() else ""
                notes.append(f'<li>{text}{check_html} <a href="{escape(source, quote=True)}">공식 근거</a></li>')
            desc = ("<ul>" + "".join(notes) + "</ul>") if notes else "<p>이 버전의 검토된 변경 요약은 아직 없습니다. 공식 릴리스 원문에서 확인하세요.</p>"
            reviewed = review_state.get("reviews",{}).get(repo,{}).get(tag,{})
            if reviewed.get("reviewed_at"):
                desc += "<p>자동 원문 검토: "+escape(str(reviewed["reviewed_at"])[:10])+"</p>"
                if reviewed.get("status")=="insufficient" and reviewed.get("reason"):
                    desc += "<p>상세 확인 불가: "+escape(str(reviewed["reason"]))+"</p>"
                if row.get("source_hash") and row.get("source_hash")!=reviewed.get("source_hash"):
                    desc += "<p>공식 본문 개정 감지 · 재검토 대기</p>"
            labels = {"breaking":"호환성","config":"설정","performance":"성능·비용","security":"보안","feature":"기능","fix":"수정"}
            signals = []
            for signal in row.get("signals", []):
                if isinstance(signal, dict) and signal.get("category") in labels and type(signal.get("count")) is int and signal["count"] > 0:
                    signals.append(f'{labels[signal["category"]]} {signal["count"]}')
            if signals:
                desc += "<p>자동 검토 후보(키워드 분류, 확정된 영향 아님): " + " · ".join(signals) + "</p>"
            analysis = BASE + "/releases.html?" + urlencode({"tool":repo,"from":"previous","to":tag})
            desc += f'<p>공식 발행일(UTC): {published.isoformat()} · <a href="{escape(analysis, quote=True)}">이 버전 영향 분석</a></p>'
            item = {
                "title": f"{name} {tag}",
                "link": official,
                "guid": "urn:restatolabs:release:" + key + ":" + quote(tag, safe=""),
                "date": published,
                "category": name,
                "description": desc,
            }
            releases[item["guid"]] = item
        by_repo[key] = {"repo": repo, "name": name, "status": snapshot.get("status", "missing"), "checked_at": snapshot.get("checked_at"), "items": list(releases.values())}
    return list(by_repo.values())


def add(parent, name, content):
    ET.SubElement(parent, name).text = content


def render(projects, path, name):
    root = ET.Element("rss", {"version": "2.0"})
    channel = ET.SubElement(root, "channel")
    add(channel, "title", f"노트 · {name} 릴리스")
    add(channel, "link", BASE + "/subscribe.html")
    dates = [p["checked_at"] for p in projects if isinstance(p["checked_at"], str)]
    stale = any(p["status"] != "fresh" for p in projects)
    status = " 일부 데이터는 마지막 성공 수집본입니다." if stale else ""
    desc = "관심 도구의 정식 GitHub 릴리스와 검토된 요약입니다. 발행일은 UTC 날짜 기준이며 RSS 시각은 날짜를 위한 자정 표기입니다." + status
    if dates:
        desc += " 최근 성공 수집: " + max(dates)[:10] + "."
    add(channel, "description", desc)
    add(channel, "language", "ko")
    ET.SubElement(channel, f"{{{ATOM}}}link", {"href": BASE + "/" + path, "rel": "self", "type": "application/rss+xml"})
    entries = [item for project in projects for item in project["items"]]
    entries.sort(key=lambda item: (item["date"], item["guid"]), reverse=True)
    for item in entries:
        elem = ET.SubElement(channel, "item")
        add(elem, "title", item["title"])
        add(elem, "link", item["link"])
        ET.SubElement(elem, "guid", {"isPermaLink": "false"}).text = item["guid"]
        # Catalog records UTC published day, not the original time; avoid build time as pubDate.
        add(elem, "pubDate", format_datetime(datetime.combine(item["date"], time.min, tzinfo=timezone.utc), usegmt=True))
        add(elem, "category", item["category"])
        add(elem, "description", item["description"])
    ET.indent(root, space="  ")
    return ET.tostring(root, encoding="utf-8", xml_declaration=True)


def generate(watchlist, catalog, curated, out_dir, review_state=None):
    projects = collect_items(watchlist, catalog, curated, review_state)
    files = {feed_path(): render(projects, feed_path(), "전체 도구")}
    for p in projects:
        path = feed_path(p["repo"])
        files[path] = render([p], path, p["name"])
    for relative, content in files.items():
        target = out_dir / relative
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_bytes(content)
    return {path: content for path, content in files.items()}


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--root", type=Path, default=ROOT, help="watchlist, release catalog, curated JSON directory")
    parser.add_argument("--out-dir", type=Path, default=None, help="output root (defaults to --root)")
    args = parser.parse_args()
    inputs = [json.loads((args.root / f).read_text(encoding="utf-8")) for f in ("watchlist.json", "release-catalog.json", "release-curated.json")]
    state_path = args.root / "release-review-state.json"
    state=json.loads(state_path.read_text(encoding="utf-8")) if state_path.exists() else {}
    files = generate(*inputs, args.out_dir or args.root, state)
    print(f"release RSS: {len(files)} feeds")
    for path in files:
        print(path)


if __name__ == "__main__":
    main()
