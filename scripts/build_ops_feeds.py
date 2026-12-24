#!/usr/bin/env python3
"""Render public operation feeds from existing local snapshots, without network/AI calls."""
import argparse
import datetime as dt
import hashlib
import html
import json
import re
import xml.etree.ElementTree as ET
from email.utils import format_datetime
from pathlib import Path
from urllib.parse import urlsplit, unquote

ROOT = Path(__file__).resolve().parents[1]
BASE = "https://notes.restatolabs.com"
PREFIX = "rss/operations"
CALENDAR = "calendar/model-retirements.ics"
ATOM = "http://www.w3.org/2005/Atom"
ET.register_namespace("atom", ATOM)
UTC = dt.timezone.utc
KST = dt.timezone(dt.timedelta(hours=9))
INCIDENTS = {
    "openai": ("OpenAI", "공식 상태 페이지 전체", {"status.openai.com"}),
    "anthropic": ("Anthropic", "공식 Claude 상태 페이지 전체", {"status.claude.com", "status.anthropic.com"}),
    "google": ("Google Cloud", "공개 중대 AI 관련 공지", {"status.cloud.google.com"}),
    "aws": ("AWS Bedrock", "공개 RSS의 Bedrock 명시 공지", {"status.aws.amazon.com", "health.aws.amazon.com"}),
    "azure": ("Microsoft Azure", "공개 RSS의 Azure OpenAI·AI Foundry 명시 공지", {"status.azure.com", "azure.status.microsoft"}),
}
RETIREMENTS = {
    "openai": ("OpenAI", "OpenAI API", {"developers.openai.com"}),
    "anthropic": ("Anthropic", "Anthropic 운영 API", {"platform.claude.com"}),
    "google-cloud": ("Google Cloud", "Gemini platform 관리형 모델", {"docs.cloud.google.com"}),
    "google-open": ("Google Cloud", "Gemini platform 오픈 모델 MaaS", {"docs.cloud.google.com"}),
    "aws": ("AWS", "Amazon Bedrock (2026-09-07 이전 출시 모델)", {"docs.aws.amazon.com"}),
}
PART = re.compile(r"^[A-Za-z0-9_.-]+$")
BAD_XML = re.compile(r"[\x00-\x08\x0B\x0C\x0E-\x1F\uD800-\uDFFF\uFFFE\uFFFF]")
DATE = re.compile(r"^\d{4}-\d{2}-\d{2}$")
STATES = {"investigating": "조사 중", "identified": "원인 확인", "monitoring": "복구 모니터링", "ongoing": "진행 중", "resolved": "해결", "postmortem": "사후 보고", "completed": "종료", "notice": "공개 공지", "unknown": "미확인"}
STATUS = {"fresh": "완전 수집", "partial": "부분 수집", "stale": "마지막 성공 기록", "unavailable": "미수집"}


def clean(value, limit=1000):
    return BAD_XML.sub("", str(value or "")).strip()[:limit]


def arr(value):
    return value if isinstance(value, list) else []


def stamp(value):
    if not isinstance(value, str):
        return None
    try:
        parsed = dt.datetime.fromisoformat(value.replace("Z", "+00:00"))
        return parsed.astimezone(UTC) if parsed.tzinfo else None
    except (ValueError, OverflowError):
        return None


def day(value):
    if not isinstance(value, str) or not DATE.fullmatch(value):
        return None
    try:
        return dt.date.fromisoformat(value)
    except ValueError:
        return None


def fmt_time(value):
    return value.astimezone(KST).strftime("%Y-%m-%d %H:%M KST") if value else "미확인"


def official(raw, hosts, prefix=None):
    if not isinstance(raw, str):
        return None
    try:
        u = urlsplit(raw)
        if (u.scheme != "https" or u.netloc.lower() not in hosts or not u.hostname or
                u.username or u.password or u.port is not None or any(ord(c) < 32 for c in raw)):
            return None
        if prefix is not None and not unquote(u.path).lower().startswith(prefix.lower()):
            return None
        return raw
    except ValueError:
        return None


def key(kind, *parts):
    blob = json.dumps(parts, separators=(",", ":"), ensure_ascii=False).encode("utf-8")
    return f"urn:restatolabs:operations:{kind}:" + hashlib.sha256(blob).hexdigest()


def repo_path(repo):
    p = repo.split("/") if isinstance(repo, str) else []
    if len(p) != 2 or any(not PART.fullmatch(x) or x in {".", ".."} for x in p):
        return None
    return "/".join(p).lower()


def describe(*parts):
    return "".join(f"<p>{html.escape(clean(p, 2500))}</p>" for p in parts if p)


def snapshots(data, keyname, idname):
    # Missing/unsupported schema must remain unavailable.
    if not isinstance(data, dict) or data.get("schema") != 1:
        return {}
    return {s.get(idname): s for s in arr(data.get(keyname)) if isinstance(s, dict) and isinstance(s.get(idname), str)}


def incident_groups(data, today):
    cutoff = today - dt.timedelta(days=90)
    sources = snapshots(data, "sources", "id")
    result = {}
    for sid, (name, scope, hosts) in INCIDENTS.items():
        s = sources.get(sid, {})
        checked = stamp(s.get("history_checked_at"))
        status = "수집 미확인" if checked is None else ("마지막 성공 기록" if s.get("history_error") else "공개 기록 수집 성공")
        scope = clean(s.get("scope")) or scope
        items = {}
        for row in arr(s.get("incidents")) if checked else []:
            if not isinstance(row, dict):
                continue
            rid, title = clean(row.get("id"), 160), clean(row.get("title"), 300)
            start, end, update = (stamp(row.get(k)) for k in ("start", "end", "updated_at"))
            url = official(row.get("url"), hosts)
            if not (rid and title and start and url):
                continue
            if max(x.astimezone(KST).date() for x in (start,end,update) if x) < cutoff and row.get("state") not in {"ongoing","investigating","identified","monitoring"}:
                continue
            state = STATES.get(row.get("state"), "미확인")
            kind = {"started": "공식 시작", "created": "공식 등록", "published": "공식 공지 발행"}.get(row.get("start_kind"), "공식 기록 시각")
            components = ", ".join(clean(x, 100) for x in arr(row.get("components"))[:30])
            regions = ", ".join(clean(x, 80) for x in arr(row.get("regions"))[:60])
            guid = key("incident", sid, rid)
            items[guid] = {
                "title": f"[{name} · {state}] {title}", "link": url, "guid": guid,
                "published": start, "order": (update or end or start).astimezone(KST).date(), "category": f"장애 · {name}",
                "description": describe(f"범위: {scope}. 출처 상태: {state}. 영향 등급: {clean(row.get('severity')) or '미확인'}.",
                    f"{kind}: {fmt_time(start)}", f"명시된 해결 시각: {fmt_time(end)}" if end else None,
                    f"공식 갱신: {fmt_time(update)}" if update else None, f"제품: {components}" if components else None,
                    f"지역: {regions}" if regions else None, "공개 공지 기록이며 무장애·가동률을 뜻하지 않습니다.")
            }
        result[sid] = {"name": name, "scope": scope, "status": status, "checked": checked, "items": list(items.values())}
    return result


def security_groups(data, watchlist, today):
    cutoff = today - dt.timedelta(days=90)
    sources = {k.lower(): v for k, v in snapshots(data, "projects", "repo").items()}
    result = {}
    for p in arr(watchlist.get("projects")) if isinstance(watchlist, dict) else []:
        if not isinstance(p, dict):
            continue
        repo = repo_path(p.get("repo"))
        if not repo or repo in result:
            continue
        name = clean(p.get("name")) or repo
        s = sources.get(repo, {})
        checked = stamp(s.get("checked_at"))
        status = STATUS.get(s.get("status"), "수집 미확인") if checked else "수집 미확인"
        items = {}
        for row in arr(s.get("advisories")) if checked else []:
            if not isinstance(row, dict):
                continue
            rid = clean(row.get("id"), 100)
            if not re.fullmatch(r"GHSA-[a-z0-9]+-[a-z0-9]+-[a-z0-9]+", rid, re.I):
                continue
            url = official(row.get("url"), {"github.com"}, "/" + repo + "/security/advisories/")
            published, updated = stamp(row.get("published")), stamp(row.get("updated"))
            if not url:
                continue
            if (published or updated) and max(x.astimezone(KST).date() for x in (published,updated) if x) < cutoff:
                continue
            severity = clean(row.get("severity"), 30) or "미확인"
            cve = clean(row.get("cve"), 60)
            affected = []
            for a in arr(row.get("affected"))[:30]:
                if not isinstance(a, dict):
                    continue
                affected.append(" · ".join(x for x in (clean(a.get("ecosystem"), 40), clean(a.get("package"), 150),
                      "영향 범위: " + (clean(a.get("range"), 300) or "미기재"),
                      "수정 버전: " + (clean(a.get("fixed"), 100) or "미기재")) if x))
            guid = key("security", repo, rid.lower())
            items[guid] = {
                "title": f"[{name} · {severity}] {rid}" + (f" / {cve}" if cve else ""),
                "link": url, "guid": guid, "published": published,
                "order": (updated or published).astimezone(KST).date() if (updated or published) else None, "category": "보안 · " + name,
                "description": describe(f"공식 저장소: {repo}. 심각도: {severity}.",
                    f"공식 발표: {fmt_time(published)}" if published else None,
                    f"공식 수정: {fmt_time(updated)}" if updated else None, *affected,
                    "공개 권고 메타데이터입니다. 실제 설치 버전의 취약 여부는 공식 권고와 대조해야 합니다.")
            }
        result[repo] = {"name": name, "scope": repo + " 공식 공개 권고", "status": status, "checked": checked, "items": list(items.values())}
    return result


def retirement_groups(data, today):
    sources = snapshots(data, "sources", "id")
    cutoff = today - dt.timedelta(days=90)
    result, events = {}, {}
    for sid, (name, default_scope, hosts) in RETIREMENTS.items():
        s = sources.get(sid, {})
        checked = stamp(s.get("checked_at"))
        scope = clean(s.get("scope")) or default_scope
        status = "수집 미확인" if not checked else ("마지막 검증 기록 (부분 범위)" if s.get("coverage") == "manual_partial" else ("마지막 성공 기록" if s.get("error") else "공식 문서 수집 성공"))
        items = {}
        for row in arr(s.get("rows")) if checked else []:
            if not isinstance(row, dict):
                continue
            model, context = clean(row.get("model"), 250), clean(row.get("context"), 180)
            url = official(row.get("source_url"), hosts) or official(s.get("url"), hosts)
            when, notice = day(row.get("deadline")), day(row.get("notice"))
            state, kind = row.get("state"), row.get("date_kind")
            if not model or not url or state not in {"announced", "retired"}:
                continue
            regions = sorted({clean(r, 100) for r in arr(row.get("regions")) if clean(r, 100)})
            exact = bool(when and kind == "exact")
            # Keep upcoming dates and unresolved announcements; otherwise retain
            # only recent notice/deadline dates in subscription feeds.
            if not (state == "announced" and (not exact or when >= today)) and not any(d and d >= cutoff for d in (notice,when)):
                continue
            status_label = "공식 종료" if state == "retired" else ("종료일 경과" if exact and when < today else ("종료 예정" if exact else "종료 공지"))
            date_label = when.isoformat() if exact else ((when.isoformat() + " 이후 (최소 보장일)") if when and kind == "not_before" else "확정일 미기재")
            # Identity excludes deadline, state and replacement: a changed date updates the same entry.
            # Source, product context and region bundle must never collapse distinct schedules.
            ident = key("retirement", sid, model, context, regions)
            title = f"[{name} · {status_label}] {model} — {date_label}"
            details = [f"범위: {scope}" + (f" · {context}" if context else ""), f"종료일: {date_label}",
                       f"공지/Legacy 날짜 (공식 날짜 표기): {notice.isoformat()}" if notice else None,
                       f"대상 리전: {', '.join(regions)}" if regions else None,
                       f"공식 대체 안내: {clean(row.get('replacement'), 300)}" if row.get("replacement") else None,
                       "정확한 종료 시각·시간대는 추정하지 않습니다."]
            # Dates without times are not invented as an RSS pubDate. They can still order records.
            item = {"title": title, "link": url, "guid": ident, "published": None, "order": notice,
                    "category": f"모델 종료 · {name}", "description": describe(*details)}
            # Defensive handling of ambiguous duplicated identity; preserve distinct rows instead of silently collapsing.
            if ident in items:
                if items[ident] == item:
                    continue
                suffix = key("retirement-conflict", ident, date_label, notice.isoformat() if notice else None)
                item["guid"] = suffix
                items[suffix] = item
                # Conflicting rows cannot be safely turned into calendar events.
                events.pop(ident, None)
                continue
            items[ident] = item
            if exact and state == "announced" and when >= today:
                events[ident] = {"uid": ident.rsplit(":", 1)[-1] + "@notes.restatolabs.com",
                                 "date": when, "stamp": checked, "summary": f"[{name}] {model} 지원 종료",
                                 "description": "\n".join(x for x in details if x) + f"\n검증 상태: {status}\n공식 출처: {url}",
                                 "url": url}
        result[sid] = {"name": name, "scope": scope, "status": status, "checked": checked, "items": list(items.values())}
    return result, sorted(events.values(), key=lambda x: (x["date"], x["uid"]))


def add(parent, tag, value):
    ET.SubElement(parent, tag).text = value


def render(groups, path, title):
    root = ET.Element("rss", {"version": "2.0"})
    channel = ET.SubElement(root, "channel")
    add(channel, "title", f"노트 · {title}")
    add(channel, "link", BASE + "/subscribe.html#operations")
    coverage = " / ".join(f'{g["name"]} ({g["scope"]}): {g["status"]}' for g in groups) or "등록된 출처 없음"
    add(channel, "description", "공개 원문 기록입니다. 최근 90일의 장애·보안 공개/수정 기록과 진행 중 장애, 최근 90일 및 예정·미정 모델 종료 공지를 포함합니다. 상세 이력은 레이더에서 확인하세요. 장애 공지가 없다고 정상이라고 단정하거나, 보안 권고가 없다고 안전하다고 단정하지 않습니다. 정확한 모델 종료일 외에는 추정하지 않으며 공식 공지 날짜에 시각이 없으면 RSS 발행 시각도 생략합니다. 출처 상태: " + coverage)
    add(channel, "language", "ko")
    ET.SubElement(channel, f"{{{ATOM}}}link", {"href": BASE + "/" + path, "rel": "self", "type": "application/rss+xml"})
    items = list({item["guid"]: item for g in groups for item in g["items"]}.values())
    items.sort(key=lambda x: (x.get("order") or dt.date.min, x.get("published") or dt.datetime.min.replace(tzinfo=UTC), x["guid"]), reverse=True)
    for item in items:
        el = ET.SubElement(channel, "item")
        add(el, "title", item["title"])
        add(el, "link", item["link"])
        ET.SubElement(el, "guid", {"isPermaLink": "false"}).text = item["guid"]
        if item["published"]:
            add(el, "pubDate", format_datetime(item["published"], usegmt=True))
        add(el, "category", item["category"])
        add(el, "description", item["description"])
    ET.indent(root, space="  ")
    # lastBuildDate is deliberately omitted: no fictitious change on routine regeneration.
    return ET.tostring(root, encoding="utf-8", xml_declaration=True)


def ical_text(s):
    return clean(s, 10000).replace("\\", "\\\\").replace("\r\n", "\n").replace("\r", "\n").replace("\n", "\\n").replace(";", "\\;").replace(",", "\\,")


def fold(line):
    # RFC 5545: 75 octets excluding CRLF, continuation begins with one space.
    output, current = [], ""
    for char in line:
        if len((current + char).encode("utf-8")) > 75:
            output.append(current)
            current = " "
        current += char
    output.append(current)
    return "\r\n".join(output)


def render_calendar(events, groups):
    statuses = " / ".join(f'{g["name"]} ({g["scope"]}): {g["status"]}' for g in groups) or "등록된 출처 없음"
    lines = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//RestatoLabs//Official Model Retirement Dates//KO",
             "CALSCALE:GREGORIAN", "METHOD:PUBLISH", "X-WR-CALNAME:" + ical_text("노트 · 모델 지원 종료"),
             "X-WR-CALDESC:" + ical_text("공식 문서의 확정 종료일만 포함합니다. 빈 일정은 종료 계획 없음이 아닙니다. " + statuses),
             "REFRESH-INTERVAL;VALUE=DURATION:P1D", "X-PUBLISHED-TTL:P1D"]
    for e in events:
        date = e["date"]
        observed = e["stamp"].strftime("%Y%m%dT%H%M%SZ")
        lines += ["BEGIN:VEVENT", "UID:" + e["uid"], "DTSTAMP:" + observed,
                  "DTSTART;VALUE=DATE:" + date.strftime("%Y%m%d"),
                  "DTEND;VALUE=DATE:" + (date + dt.timedelta(days=1)).strftime("%Y%m%d"),
                  "SUMMARY:" + ical_text(e["summary"]), "DESCRIPTION:" + ical_text(e["description"]),
                  "URL:" + e["url"], "TRANSP:TRANSPARENT", "END:VEVENT"]
    return ("\r\n".join(fold(line) for line in lines + ["END:VCALENDAR"]) + "\r\n").encode("utf-8")


def generate(incidents, security, deprecations, watchlist, out_dir, today=None):
    today = today or dt.datetime.now(KST).date()
    ig = incident_groups(incidents, today)
    sg = security_groups(security, watchlist, today)
    dg, calendar = retirement_groups(deprecations, today)
    files = {}
    for section, groups, title in (("incidents", ig, "장애"), ("security", sg, "보안"), ("retirements", dg, "모델 종료")):
        path = f"{PREFIX}/{section}.xml"
        files[path] = render(list(groups.values()), path, title)
        for ident, group in groups.items():
            path = f"{PREFIX}/{section}/{ident}.xml"
            files[path] = render([group], path, f"{title} · {group['name']} ({group['scope']})")
    path = f"{PREFIX}/all.xml"
    files[path] = render(list(ig.values()) + list(sg.values()) + list(dg.values()), path, "전체 운영 레이더")
    files[CALENDAR] = render_calendar(calendar, list(dg.values()))
    for rel, blob in files.items():
        p = out_dir / rel
        p.parent.mkdir(parents=True, exist_ok=True)
        p.write_bytes(blob)
    return files


def read(path):
    try:
        value = json.loads(path.read_text(encoding="utf-8"))
        return value if isinstance(value, dict) else {}
    except (OSError, ValueError):
        return {}


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--root", type=Path, default=ROOT)
    parser.add_argument("--out-dir", type=Path, default=None)
    args = parser.parse_args()
    sources = [read(args.root / f) for f in ("incidents-data.json", "security-data.json", "deprecations-data.json", "watchlist.json")]
    files = generate(*sources, args.out_dir or args.root)
    print(f"Operations subscriptions: {len(files)-1} RSS feeds, one calendar")
    for path, content in files.items():
        print(path, content.count(b"<item>") if path.endswith(".xml") else content.count(b"BEGIN:VEVENT"), "items")


if __name__ == "__main__":
    main()
