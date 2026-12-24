#!/usr/bin/env python3
"""Collect official public incident records. No keys, synthetic probes or inferred uptime."""
import argparse
import concurrent.futures
import datetime as dt
import hashlib
import json
import re
import xml.etree.ElementTree as ET
from email.utils import parsedate_to_datetime
from pathlib import Path
from urllib.error import HTTPError
from urllib.parse import urljoin, urlparse
from urllib.request import Request, urlopen

UTC = dt.timezone.utc
MAX_BYTES = 20_000_000
MAX_RECORDS = 400
HISTORY_DAYS = 90
SOURCES = {
    "openai": {"name": "OpenAI", "scope": "공식 상태 페이지 전체 · API, ChatGPT, Codex 등",
               "url": "https://status.openai.com/", "kind": "statuspage", "cap": 25},
    "anthropic": {"name": "Anthropic", "scope": "공식 Claude 상태 페이지 전체 · API, Claude Code 등",
                  "url": "https://status.claude.com/", "kind": "statuspage", "cap": 50},
    "google": {"name": "Google Cloud", "scope": "Cloud Service Health 공개 중대 공지 중 AI·Vertex·Agent Platform 관련",
               "url": "https://status.cloud.google.com/", "kind": "google"},
    "aws": {"name": "AWS Bedrock", "scope": "AWS 공개 RSS 중 Amazon Bedrock 명시 공지",
            "url": "https://health.aws.amazon.com/health/status", "kind": "rss",
            "feed": "https://status.aws.amazon.com/rss/all.rss"},
    "azure": {"name": "Microsoft Azure", "scope": "Azure 공개 RSS 중 Azure OpenAI·AI Foundry 명시 공지",
              "url": "https://azure.status.microsoft/en-us/status/", "kind": "rss",
              "feed": "https://status.azure.com/en-us/status/feed/"},
}
HOSTS = {
    "openai": {"status.openai.com"}, "anthropic": {"status.claude.com", "status.anthropic.com"},
    "google": {"status.cloud.google.com"}, "aws": {"status.aws.amazon.com", "health.aws.amazon.com"},
    "azure": {"status.azure.com", "azure.status.microsoft"},
}
GOOGLE_AI = re.compile(r"\b(?:vertex ai|vertex gemini|agent platform|agent endpoint|agent registry|agent engine|gemini|ai platform|ai studio|model garden|provisioned throughput)\b", re.I)
RSS_FILTER = {
    "aws": re.compile(r"\b(?:amazon\s+)?bedrock\b", re.I),
    "azure": re.compile(r"\b(?:azure\s+openai|azure\s+ai\s+foundry|microsoft\s+foundry|azure\s+ai\s+services|azure\s+ai\s+model\s+inference)\b", re.I),
}
OPEN = {"investigating", "identified", "monitoring", "ongoing"}
TERMINAL = {"resolved", "postmortem", "completed"}

def stamp(value):
    if not isinstance(value, str):
        return None
    try:
        x = dt.datetime.fromisoformat(value.replace("Z", "+00:00"))
    except ValueError:
        try: x = parsedate_to_datetime(value)
        except (ValueError, OverflowError, TypeError): return None
    if x.tzinfo is None:
        return None
    return x.astimezone(UTC).isoformat()

def text(value, limit=300):
    return re.sub(r"\s+", " ", str(value or "")).strip()[:limit]

def safe_url(value, provider, fallback=None):
    if not isinstance(value, str):
        return fallback
    u = urlparse(urljoin(SOURCES[provider]["url"], value))
    # Official source link only; no URL from RSS or upstream content may acquire a different domain.
    if u.scheme == "https" and u.hostname in HOSTS[provider] and not u.username and not u.password and u.port is None:
        return u.geturl()
    if u.scheme == "http" and u.hostname in HOSTS[provider] and not u.username and not u.password and u.port is None:
        return u._replace(scheme="https").geturl()
    return fallback

def fetch(url, provider):
    if not safe_url(url, provider):
        raise ValueError("unexpected_source")
    req = Request(url, headers={"User-Agent": "RestatoLabsNotes/1.0 (public status monitor)", "Accept": "application/json,application/rss+xml,application/xml,*/*"})
    with urlopen(req, timeout=15) as resp:
        if not safe_url(resp.geturl(), provider):
            raise ValueError("unexpected_redirect")
        blob = resp.read(MAX_BYTES + 1)
        if len(blob) > MAX_BYTES:
            raise ValueError("response_too_large")
    return blob

def fetch_json(url, provider):
    return json.loads(fetch(url, provider))

def names(values):
    return sorted(set(text(x.get("name") or x.get("title") or x.get("current_title"), 100) for x in values if isinstance(x, dict)) - {""})

def statuspage_incidents(provider, payload):
    if not isinstance(payload, dict) or not isinstance(payload.get("incidents"), list):
        raise ValueError("invalid_history")
    result = []
    for x in payload["incidents"]:
        if not isinstance(x, dict):
            raise ValueError("invalid_incident")
        ident = x.get("id")
        started = stamp(x.get("started_at")) or stamp(x.get("created_at"))
        if not isinstance(ident, str) or not re.fullmatch(r"[a-zA-Z0-9_-]{1,80}", ident) or not started or not text(x.get("name")):
            raise ValueError("invalid_incident")
        status = text(x.get("status"), 24).lower()
        # No inferred close; use explicit API close timestamps only for terminal records.
        ended = stamp(x.get("resolved_at")) if status in TERMINAL else None
        if ended and ended < started:
            ended = None
        result.append({
            "id": ident, "title": text(x["name"]), "state": status if status in OPEN | TERMINAL else "unknown",
            "severity": text(x.get("impact"), 24).lower() or "unknown",
            "start": started, "start_kind": "started" if stamp(x.get("started_at")) else "created",
            "end": ended, "updated_at": stamp(x.get("updated_at")), "components": names(x.get("components") or []),
            "regions": [], "url": SOURCES[provider]["url"].rstrip("/") + "/incidents/" + ident
        })
    return result

def statuspage_summary(provider, payload):
    if not isinstance(payload, dict) or not isinstance(payload.get("status"), dict) or not isinstance(payload.get("components"), list):
        raise ValueError("invalid_summary")
    status = payload["status"]
    indicator = text(status.get("indicator"), 24).lower()
    if indicator not in {"none", "minor", "major", "critical", "maintenance"}:
        raise ValueError("unknown_indicator")
    affected = []
    for x in payload["components"]:
        if not isinstance(x, dict):
            continue
        s = text(x.get("status"), 40)
        n = text(x.get("name"), 100)
        if s and n and s != "operational":
            affected.append({"name": n, "status": s})
    return {"indicator": indicator, "description": text(status.get("description"), 140), "affected": affected[:30]}

def google_incidents(payload):
    if not isinstance(payload, list):
        raise ValueError("invalid_google_history")
    result = []
    for x in payload:
        if not isinstance(x, dict) or not isinstance(x.get("affected_products", []), list):
            raise ValueError("invalid_google_incident")
        products = [p for p in x.get("affected_products", []) if isinstance(p, dict) and
                    GOOGLE_AI.search(str(p.get("title", "")) + " " + str(p.get("current_title", "")))]
        legacy = text(x.get("service_name"), 100)
        if not products and not GOOGLE_AI.search(legacy):
            continue
        components = names(products) or [legacy]
        ident, start = x.get("id"), stamp(x.get("begin"))
        if not isinstance(ident, str) or not ident or not start:
            raise ValueError("invalid_google_incident")
        end = stamp(x.get("end"))
        if x.get("end") and not end:
            raise ValueError("invalid_google_end")
        if end and end < start:
            raise ValueError("invalid_google_range")
        # Schema uses absence of end to denote unresolved; not absence from latest history.
        state = "resolved" if end else "ongoing"
        summary = text(x.get("external_desc")) or "공개 서비스 장애 공지"
        result.append({"id": ident[:100], "title": summary, "state": state, "severity": text(x.get("severity") or x.get("status_impact"), 40).lower() or "unknown",
                       "start": start, "start_kind": "started", "end": end, "updated_at": stamp(x.get("modified")),
                       "components": components, "regions": names((x.get("currently_affected_locations") or []) + (x.get("previously_affected_locations") or [])),
                       "url": safe_url(x.get("uri"), "google", SOURCES["google"]["url"])})
    return result

def rss_notices(provider, raw):
    if b"<!DOCTYPE" in raw.upper() or b"<!ENTITY" in raw.upper():
        raise ValueError("invalid_rss")
    root = ET.fromstring(raw)
    channel = root.find("channel")
    if root.tag != "rss" or channel is None or not channel.findtext("title"):
        raise ValueError("invalid_rss")
    expected = "azure" if provider == "azure" else "(aws|amazon)"
    if not re.search(expected, channel.findtext("title") or "", re.I):
        raise ValueError("unexpected_rss_title")
    records = []
    for item in channel.findall("item"):
        title = text(item.findtext("title"))
        # AWS/Azure global feed; retain only explicit AI product mentions in title/category.
        # Descriptions are not reliably service fields, so do not classify via prose.
        categories = " ".join(text(c.text, 160) for c in item.findall("category"))
        guid = text(item.findtext("guid"), 240)
        # AWS GUID often includes the service key even when title is generic.
        filter_text = title + " " + categories + (" " + guid if provider == "aws" else "")
        if not RSS_FILTER[provider].search(filter_text):
            continue
        url = safe_url(item.findtext("link"), provider, SOURCES[provider]["url"])
        started = stamp(item.findtext("pubDate"))
        if not started or not title:
            raise ValueError("invalid_rss_item")
        # One announcement, not one incident; do not turn pubDate into an outage start/end.
        key = hashlib.sha256((provider + "|" + (guid or (title + "|" + started))).encode()).hexdigest()[:32]
        records.append({"id": key, "title": title, "state": "notice", "severity": "unknown",
                        "start": started, "start_kind": "published", "end": None, "updated_at": None,
                        "components": ["Amazon Bedrock" if provider=="aws" else "Azure AI 서비스"], "regions": [],
                        "url": url})
    return records

def merge_history(old, new, now):
    cutoff = (dt.datetime.fromisoformat(now) - dt.timedelta(days=HISTORY_DAYS)).isoformat()
    records = {}
    for r in old:
        if isinstance(r, dict) and isinstance(r.get("id"), str):
            records[r["id"]] = r
    for r in new:
        records[r["id"]] = dict(r, last_seen_at=now)
    # Keep older unresolved observations as archival data until a close is published.
    rows = [r for r in records.values() if r.get("start") and (r["start"] >= cutoff or (r.get("state") in OPEN and r.get("last_seen_at", "") >= cutoff))]
    return sorted(rows, key=lambda r: (r.get("start", ""), r.get("id", "")), reverse=True)[:MAX_RECORDS]

def reason(exc):
    if isinstance(exc, HTTPError): return "HTTP " + str(exc.code)
    return type(exc).__name__

def capture(provider, previous, now, json_loader=fetch_json, raw_loader=fetch):
    source = SOURCES[provider]
    result = {**source, "id": provider, "attempted_at": now,
              "status_checked_at": previous.get("status_checked_at"), "history_checked_at": previous.get("history_checked_at"),
              "status_error": None, "history_error": None, "current": previous.get("current"),
              "incidents": previous.get("incidents", []), "active_ids": previous.get("active_ids", [])}
    if source["kind"] == "statuspage":
        try:
            summary = json_loader(source["url"] + "api/v2/summary.json", provider)
            result.update(current=statuspage_summary(provider, summary), status_checked_at=now)
        except Exception as e:
            result["status_error"] = reason(e)
        try:
            incidents = statuspage_incidents(provider, json_loader(source["url"] + "api/v2/incidents.json", provider))
            result.update(incidents=merge_history(result["incidents"], incidents, now),
                          history_checked_at=now, active_ids=[r["id"] for r in incidents if r["state"] in OPEN])
        except Exception as e:
            result["history_error"] = reason(e)
    elif source["kind"] == "google":
        try:
            incidents = google_incidents(json_loader(source["url"]+"incidents.json", provider))
            active = [r["id"] for r in incidents if r["state"] in OPEN]
            result.update(incidents=merge_history(result["incidents"], incidents, now),
                          history_checked_at=now, active_ids=active,
                          status_checked_at=now, current={"indicator":"public_ongoing" if active else "public_no_ongoing", "description":"", "affected":[]})
        except Exception as e:
            result.update(status_error=reason(e), history_error=reason(e))
    else:
        # RSS is a notice stream, never a status/health source.
        try:
            notices = rss_notices(provider, raw_loader(source["feed"], provider))
            result.update(incidents=merge_history(result["incidents"], notices, now),
                          history_checked_at=now, status_checked_at=now,
                          current={"indicator":"notice_only", "description":"", "affected":[]}, active_ids=[])
        except Exception as e:
            result.update(status_error=reason(e), history_error=reason(e))
    return result

def collect(previous, now):
    prior = {s["id"]:s for s in previous.get("sources", []) if isinstance(s,dict) and s.get("id") in SOURCES} if previous.get("schema")==1 else {}
    with concurrent.futures.ThreadPoolExecutor(max_workers=len(SOURCES)) as ex:
        futures = [ex.submit(capture, p, prior.get(p, {}), now) for p in SOURCES]
        sources = [f.result() for f in futures]
    return {"schema":1,"checked_at":now,"sources":sources}

def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--out", required=True, type=Path)
    a = parser.parse_args()
    previous = json.loads(a.out.read_text()) if a.out.exists() else {}
    result = collect(previous, dt.datetime.now(UTC).isoformat())
    a.out.parent.mkdir(parents=True, exist_ok=True)
    tmp = a.out.with_suffix(".tmp")
    tmp.write_text(json.dumps(result, ensure_ascii=False, separators=(",",":"))+"\n", encoding="utf-8")
    tmp.replace(a.out)
    for s in result["sources"]:
        print(s["id"], "status:", s["status_error"] or "ok", "history:", s["history_error"] or "ok", "records:", len(s["incidents"]))

if __name__ == "__main__":
    main()
