#!/usr/bin/env python3
"""watchlist.json에 적힌 프로젝트들의 새 릴리스를 모아 블로그 글로 만든다.

- 각 프로젝트의 GitHub 릴리스 중 최근 7일 안에 나온 것만 모은다.
- 새 릴리스가 하나도 없으면 글을 만들지 않는다.
- stack-news-YYYY-MM-DD.html 을 만들고 index.html 최근 글 맨 위에 카드를 넣는다.
"""
import html
import json
import re
import sys
import urllib.request
from datetime import datetime, timedelta, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
KST = timezone(timedelta(hours=9))

def load_projects():
    """watchlist.json에서 챙길 프로젝트 목록을 읽는다. 도구 추가는 그 파일에 한 줄."""
    path = ROOT / "watchlist.json"
    data = json.loads(path.read_text(encoding="utf-8"))
    return [(p["name"], p["repo"], p.get("desc", "")) for p in data["projects"]]


def fetch_releases(repo):
    url = f"https://api.github.com/repos/{repo}/releases?per_page=15"
    req = urllib.request.Request(
        url,
        headers={
            "User-Agent": "muse-blog-stack-news",
            "Accept": "application/vnd.github+json",
        },
    )
    with urllib.request.urlopen(req, timeout=30) as resp:
        return json.load(resp)


def clean_notes(body, max_items=6):
    """릴리스 노트 마크다운에서 핵심 불릿만 뽑아 HTML 리스트로."""
    if not body:
        return ""
    items = []
    for line in body.splitlines():
        line = line.strip()
        m = re.match(r"^[-*]\s+(.*)", line)
        if not m:
            continue
        text = m.group(1)
        text = re.sub(r"\[([^\]]+)\]\([^)]+\)", r"\1", text)  # 링크 -> 텍스트
        text = re.sub(r"[*_`#]", "", text)
        text = re.sub(r"\s+by @\S+ in https?://\S+", "", text)
        text = re.sub(r"https?://\S+", "", text).strip(" -")
        if len(text) < 8 or text.lower().startswith(("full changelog", "new contributors")):
            continue
        items.append(html.escape(text[:220]))
        if len(items) >= max_items:
            break
    if not items:
        return ""
    lis = "\n".join(f"        <li>{i}</li>" for i in items)
    return f"      <ul>\n{lis}\n      </ul>\n"


def hf_section():
    """이번 주 허깅페이스 트렌딩 모델 섹션 (model_news.py의 선별 로직 재사용)."""
    try:
        import model_news

        models = model_news.pick(model_news.fetch_models(), count=5)
    except Exception as e:
        print(f"huggingface fetch failed: {e}", file=sys.stderr)
        return [], None
    if not models:
        return [], None
    lines = ["      <h2>이번 주 허깅페이스 모델</h2>",
             '      <p class="news-meta">트렌딩 상위, 파생·양자화 모델 제외</p>']
    for m in models:
        lines.append(model_news.model_section(m).rstrip("\n"))
    return lines, models[0]["id"]


def main():
    today = datetime.now(KST)
    date_str = today.strftime("%Y-%m-%d")
    date_ko = f"{today.year}년 {today.month}월 {today.day}일"
    weekday = "월화수목금토일"[today.weekday()]
    out = ROOT / f"stack-news-{date_str}.html"
    if out.exists():
        print(f"{out.name} already exists, skipping")
        return 0

    since = datetime.now(timezone.utc) - timedelta(days=7)
    sections = []
    headlines = []
    for name, repo, desc in load_projects():
        try:
            releases = fetch_releases(repo)
        except Exception as e:  # 한 프로젝트가 실패해도 나머지는 진행
            print(f"{repo}: fetch failed: {e}", file=sys.stderr)
            continue
        fresh = []
        for r in releases:
            if r.get("draft"):
                continue
            published = r.get("published_at") or ""
            try:
                when = datetime.fromisoformat(published.replace("Z", "+00:00"))
            except ValueError:
                continue
            if when >= since:
                fresh.append((when, r))
        if not fresh:
            continue
        fresh.sort(key=lambda x: x[0], reverse=True)
        latest = fresh[0][1]
        tag = latest.get("tag_name") or latest.get("name") or ""
        headlines.append(f"{name} {tag}")
        sections.append(f"      <h2>{html.escape(name)}</h2>")
        sections.append(f'      <p class="news-meta">{html.escape(desc)} · 최근 7일 릴리스 {len(fresh)}개</p>')
        for when, r in fresh[:3]:
            rtag = html.escape(r.get("tag_name") or r.get("name") or "")
            url = html.escape(r.get("html_url") or f"https://github.com/{repo}/releases")
            pre = " (프리릴리스)" if r.get("prerelease") else ""
            sections.append(
                f'      <h3><a href="{url}">{html.escape(name)} {rtag}</a>{pre}</h3>'
            )
            sections.append(
                f'      <p class="news-meta">{when.astimezone(KST).strftime("%Y-%m-%d")} 공개</p>'
            )
            notes = clean_notes(r.get("body") or "")
            if notes:
                sections.append(notes.rstrip("\n"))

    hf_lines, hf_top = hf_section()
    if hf_lines:
        sections.extend(hf_lines)
        if hf_top:
            headlines.append(f"HF 1위 {hf_top.split('/')[-1]}")

    if not sections:
        print("no fresh releases this week, skipping post")
        return 0

    headline = " · ".join(headlines)
    body = "\n".join(sections)
    page = f"""<!doctype html>
<html lang="ko">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>스택 노트 · {date_ko} · Junsu의 블로그</title>
  <meta name="description" content="쓰고 있는 LLM 도구들의 새 릴리스와 알아둘 점을 정리하는 스택 노트, {date_ko} 호입니다.">
  <link rel="stylesheet" href="style.css">
</head>
<body>
  <header class="site-header">
    <a class="logo" href="./">Junsu의 블로그</a>
    <nav><a href="https://github.com/restato">GitHub</a></nav>
  </header>
  <main>
    <article class="post">
      <p class="eyebrow">스택 노트 · LLM 도구 릴리스</p>
      <time datetime="{date_str}">{date_ko} {weekday}요일</time>
      <h1>스택 노트: {html.escape(headline)}</h1>
      <p class="lead">쓰고 있는 LLM 도구들의 새 릴리스를 모았어요. 최근 7일 안에 나온 릴리스와 이번 주 허깅페이스 트렌딩 모델을 함께 정리했습니다.</p>
{body}
      <p class="news-source">각 릴리스의 전체 변경 사항은 링크된 GitHub 릴리스 페이지에서 확인하세요. 업그레이드 전에는 마이그레이션 노트와 깨지는 변경이 없는지 먼저 보는 걸 추천합니다.</p>
    </article>
  </main>
  <footer>© {today.year} Junsu · Built with Muse</footer>
</body>
</html>
"""
    out.write_text(page, encoding="utf-8")

    index = ROOT / "index.html"
    text = index.read_text(encoding="utf-8")
    card = (
        f'      <article class="post-card">\n'
        f'        <time datetime="{date_str}">{date_ko}</time>\n'
        f'        <h3><a href="stack-news-{date_str}.html">스택 노트 · {date_ko}</a></h3>\n'
        f"        <p>LLM 도구 새 릴리스 정리 — {html.escape(headline)}.</p>\n"
        f"      </article>\n"
    )
    marker = "<!-- MODEL_NEWS_CARDS -->"
    if marker in text and f"stack-news-{date_str}.html" not in text:
        text = text.replace(marker, marker + "\n" + card, 1)
        index.write_text(text, encoding="utf-8")

    print(f"wrote {out.name}: {headline}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
