#!/usr/bin/env python3
"""블로그 인덱스 파일 자동 생성 스크립트.

루트의 글 HTML(og:type=article)에서
제목·설명·날짜·시리즈를 추출해 아래 파일들을 재생성한다.

  - feed.xml          RSS 2.0 피드
  - sitemap.xml       사이트맵 (글 + 시리즈/도구/검색/소개 페이지)
  - search-index.json 검색·관련 글용 인덱스
  - llms.txt          AI 에이전트용 블로그 안내

사용법:
  python3 scripts/build_indexes.py              # 블로그 루트에 덮어쓰기
  python3 scripts/build_indexes.py --dry-run    # 쓰지 않고 기존 파일과 차이만 출력
  python3 scripts/build_indexes.py --out-dir /tmp/out   # 다른 폴더에 출력

글 파일명과 무관하게 자동 수집한다. 기존 시리즈 분류는 유지하며 새 파일명은
본문 eyebrow의 시리즈 이름을 사용한다. 제목은 og:title, 설명은 meta
description, 날짜는 <time datetime="..."> 또는 파일명의 날짜를 쓴다.
태그는 watchlist.json의 도구 이름이 제목·본문에 등장하면 붙인다.

주의: 기존 feed.xml/llms.txt의 제목·설명은 손으로 다듬은 문구라,
재생성하면 og:title/meta description 기준으로 바뀐다.
"""

import argparse
import difflib
import html
import json
import re
import sys
from datetime import date, datetime, timezone, timedelta
from email.utils import format_datetime
from html.parser import HTMLParser
from pathlib import Path

BASE_URL = "https://notes.restatolabs.com"
ROOT = Path(__file__).resolve().parent.parent
KST = timezone(timedelta(hours=9))

SERIES = [
    ("model-news-", "모델 뉴스"),
    ("stack-news-", "스택 노트"),
    ("feature-", "기능 하나씩"),
    ("tip-", "팁"),
    ("retro-", "월간 회고"),
    ("nooa-", "도구 탐구"),
    ("stt-compare-", "비교 분석"),
    ("nemotron-", "논문 읽기"),
    ("jeveval-", "도구 탐구"),
    ("jev-research-", "도구 탐구"),
    ("auto-ontology-", "도구 탐구"),
    ("coding-agent-tokens-", "실무 노트"),
    ("self-improvement-memory-", "논문 읽기"),
    ("openbot-", "도구 탐구"),
    ("risingwave-params-", "기능 하나씩"),
    ("risingwave-deep-", "기능 하나씩"),
    ("agent-eval-", "도구 탐구"),
    ("clef-2-", "도구 탐구"),
    ("uber-agent-", "실무 노트"),
    ("looped-transformer-fusion-", "실무 노트"),
    ("claude-code-best-practice-", "실무 노트"),
    ("deepseek-v41-flash-1214-", "실무 노트"),
    ("gemini-decision-2-", "도구 탐구"),
    ("voicestudio-", "도구 탐구"),
    ("archify-", "도구 탐구"),
    ("nasiko-meta-harness-", "도구 탐구"),
    ("simplefold2-", "논문 읽기"),
    ("hermes-mobile-", "도구 탐구"),
    ("mini-frontier-lab-", "논문 읽기"),
    ("ohi-linkml-", "도구 탐구"),
    ("pesto-", "논문 읽기"),
    ("agensh-", "논문 읽기"),
    ("glimmer-", "도구 탐구"),
    ("skillnet-", "논문 읽기"),
    ("shadow-company-", "실무 노트"),
    ("hermes-agent-", "도구 탐구"),
    ("mem0-", "도구 탐구"),
    ("e2b-", "도구 탐구"),
    ("browser-use-", "도구 탐구"),
    ("livekit-agents-", "도구 탐구"),
    ("temporal-", "도구 탐구"),
    ("fastmcp-", "도구 탐구"),
    ("boris-cherny-", "실무 노트"),
    ("ai-db-", "비교 분석"),
    ("agent-memory-", "비교 분석"),
]
# 같은 날짜 글의 정렬 순서 (feed/llms는 최신순, search-index는 오래된순)
SERIES_ORDER = {"소개": 0, "모델 뉴스": 1, "스택 노트": 2, "기능 하나씩": 3, "팁": 4, "월간 회고": 5, "도구 탐구": 6, "비교 분석": 7, "논문 읽기": 8, "실무 노트": 9}
STATIC_PAGES = ["series-model.html", "series-stack.html", "series-feature.html", "series-tip.html",
                "archive.html", "about.html", "tools.html", "models.html", "gpus.html", "glossary.html", "links.html", "personas.html", "calculator.html", "recipes.html", "stt.html", "decision.html", "small-model.html", "games.html", "ai-test.html", "predict-model.html", "token-game.html", "next-token.html", "explore.html", "mcp.html", "skills.html", "trends.html", "guides.html", "releases.html", "subscribe.html", "benchmarks.html", "stack-map.html", "incidents.html", "security.html", "deprecations.html", "watch.html"]


class PostParser(HTMLParser):
    """og 메타, h1, time, article 본문 텍스트를 뽑는다."""

    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.meta = {}
        self.h1 = ""
        self.eyebrow = ""
        self.datetime = ""
        self.thumb = ""
        self.thumb_alt = ""
        self.text_parts = []
        self._in_article = 0
        self._in_h1 = False
        self._in_eyebrow = False
        self._skip = 0

    def handle_starttag(self, tag, attrs):
        a = dict(attrs)
        if tag == "meta":
            key = a.get("property") or a.get("name")
            if key and a.get("content"):
                self.meta[key] = a["content"]
        elif tag == "article" and "post" in (a.get("class") or ""):
            self._in_article += 1
        elif tag == "p" and self._in_article and "eyebrow" in (a.get("class") or "").split():
            self._in_eyebrow = True
        elif tag == "time" and a.get("datetime") and not self.datetime:
            self.datetime = a["datetime"]
        elif tag == "h1":
            self._in_h1 = True
        elif tag == "img" and self._in_article and not self.thumb:
            # 피드 썸네일: 본문 첫 그림(핵심 다이어그램/차트). OG 이미지는 제외.
            src = (a.get("src") or "").strip()
            if re.fullmatch(r"images/[A-Za-z0-9][A-Za-z0-9._-]*\.(svg|png|gif|webp)(?:\?v=[A-Za-z0-9._-]+)?", src) \
                    and not src.rsplit("/", 1)[-1].startswith("og-"):
                self.thumb = src
                self.thumb_alt = (a.get("alt") or "").strip()
        if self._in_article and tag in ("script", "style"):
            self._skip += 1

    def handle_endtag(self, tag):
        if tag == "article" and self._in_article:
            self._in_article -= 1
        elif tag == "h1":
            self._in_h1 = False
        elif tag == "p" and self._in_eyebrow:
            self._in_eyebrow = False
        if self._in_article and tag in ("script", "style") and self._skip:
            self._skip -= 1

    def handle_data(self, data):
        if self._in_h1:
            self.h1 += data
        if self._in_eyebrow:
            self.eyebrow += data
        if self._in_article and not self._skip:
            self.text_parts.append(data)


def series_of(filename, eyebrow=""):
    # 기존 글의 분류는 그대로 유지한다. 새 제목/파일명은 eyebrow에서 읽는다.
    for prefix, name in SERIES:
        if filename.startswith(prefix):
            return name
    for name in SERIES_ORDER:
        if re.match(r"^" + re.escape(name) + r"(?:\s|·|$)", eyebrow.strip()):
            return name
    return "소개" if filename == "hello.html" else "글"


def discover_posts(root):
    """글만 자동 발견하고, 글 메타가 잘못돼 누락되는 경우 발행을 중단한다."""
    for path in sorted(root.glob("*.html")):
        source = path.read_text(encoding="utf-8")
        parser = PostParser()
        parser.feed(re.sub(r"<!-- SEO:RELATED:START -->.*?<!-- SEO:RELATED:END -->", "", source, flags=re.S))
        is_article = parser.meta.get("og:type") == "article"
        # 글 템플릿의 독립적인 표시도 검사해 메타 누락으로 사라지는 글을 막는다.
        structured_article = any(
            re.search(r'"@type"\s*:\s*"BlogPosting"', block)
            for block in re.findall(
                r'<script\b[^>]*type=["\']application/ld\+json["\'][^>]*>(.*?)</script>',
                source, re.DOTALL | re.IGNORECASE,
            )
        )
        known_post = path.name == "hello.html" or any(
            path.name.startswith(prefix) for prefix, _ in SERIES
        )
        if not is_article:
            if structured_article or known_post:
                raise ValueError(f"{path.name}: 글의 og:type=article 메타 누락")
            continue
        yield path, parser


def load_posts(root):
    tools = []
    watchlist = root / "watchlist.json"
    if watchlist.exists():
        tools = [p["name"] for p in json.loads(watchlist.read_text())["projects"]]

    posts = []
    for path, parser in discover_posts(root):
        m = re.search(r"(\d{4}-\d{2}-\d{2})", path.name)
        date_str = (parser.datetime[:10] if parser.datetime else (m.group(1) if m else ""))
        datetime_str = parser.datetime if "T" in parser.datetime else (date_str + "T00:00:00+09:00" if date_str else "")
        title = parser.meta.get("og:title") or parser.h1.strip()
        desc = parser.meta.get("description") or parser.meta.get("og:description", "")
        text = re.sub(r"\s+", " ", " ".join(parser.text_parts)).strip()
        haystack = (title + " " + text).lower()
        tags = [t for t in tools if t.lower() in haystack]
        if not title or not date_str:
            raise ValueError(f"{path.name}: 글의 제목 또는 발행일 누락")
        series = series_of(path.name, parser.eyebrow)
        posts.append({
            "title": title,
            "url": path.name,
            "series": series,
            "date": date_str,
            "datetime": datetime_str,
            "modified": parser.meta.get("article:modified_time", "")[:10] if re.fullmatch(r"\d{4}-\d{2}-\d{2}(?:T.*)?", parser.meta.get("article:modified_time", "")) and parser.meta.get("article:modified_time", "")[:10]>=date_str else "",
            "tags": tags or [series],
            "summary": desc,
            "difficulty": parser.meta.get("difficulty", ""),
            "thumb": parser.thumb,
            "thumbAlt": parser.thumb_alt,
            # 관련 글·검색 스니펫용 경량 인덱스: 본문 앞부분만 담는다.
            # (search.html 스니펫은 이 범위 안에서 찾고, 못 찾으면 summary로 폴백)
            "text": text[:500],
        })
    return posts


def sort_key(post):
    return (post.get("datetime") or post["date"], SERIES_ORDER.get(post["series"], 9))


def esc(s):
    return html.escape(s, quote=False)


def build_feed(posts):
    items = []
    for p in sorted(posts, key=sort_key, reverse=True):
        # 실제 발행 시각을 pubDate로 쓴다. 날짜만 있으면(과거 글) 오전 9시로 폴백.
        # 날짜만으로 9시를 찍으면 오후·저녁 글의 pubDate가 발행보다 과거가 돼
        # Slack RSS 같은 리더가 새 글로 인식하지 못할 수 있다.
        try:
            d = datetime.fromisoformat(p["datetime"])
            if d.tzinfo is None:
                d = d.replace(tzinfo=KST)
            if (d.hour, d.minute, d.second) == (0, 0, 0):
                d = d.replace(hour=9)
        except (KeyError, ValueError):
            d = datetime.strptime(p["date"], "%Y-%m-%d").replace(hour=9, tzinfo=KST)
        url = f"{BASE_URL}/{p['url']}"
        items.append(f"""    <item>
      <title>{esc(p['title'])}</title>
      <link>{url}</link>
      <guid isPermaLink="true">{url}</guid>
      <pubDate>{format_datetime(d)}</pubDate>
      <category>{esc(p['series'])}</category>
      <description>{esc(p['summary'])}</description>
    </item>""")
    return f"""<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">
  <channel>
    <title>노트</title>
    <link>{BASE_URL}/</link>
    <description>허깅페이스 모델 소식, LLM 도구 릴리스 해설, 기능 하나씩 탐구하는 블로그입니다. 모델 뉴스는 매일, 스택 노트는 월요일, 기능 탐구는 수요일에 올라갑니다.</description>
    <language>ko</language>
    <atom:link href="{BASE_URL}/feed.xml" rel="self" type="application/rss+xml"/>
{chr(10).join(items)}
  </channel>
</rss>
"""


def build_sitemap(root, posts):
    latest = max((p["date"] for p in posts), default=None)
    entries = [(f"{BASE_URL}/", latest)]
    for p in sorted(posts, key=sort_key, reverse=True):
        entries.append((f"{BASE_URL}/{p['url']}", p.get("modified") or p["date"]))
    static = [n for n in STATIC_PAGES if (root / n).exists()]
    static += sorted(p.name for p in root.glob("tool-*.html"))
    for name in static:
        # Static files are checked out again on every build. Their mtime would
        # make the sitemap incorrectly claim every page changed every hour.
        entries.append((f"{BASE_URL}/{name}", latest if name == "archive.html" else None))
    urls = "\n".join(
        f"  <url>\n    <loc>{loc}</loc>" +
        (f"\n    <lastmod>{lastmod}</lastmod>" if lastmod else "") +
        "\n  </url>" for loc,lastmod in entries)
    return f"""<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
{urls}
</urlset>
"""

def build_search_index(posts):
    items = [{k: p[k] for k in ("title", "url", "series", "date", "datetime", "tags", "summary", "difficulty", "thumb", "thumbAlt", "text")}
             for p in sorted(posts, key=sort_key)]
    return json.dumps(items, ensure_ascii=False, indent=2) + "\n"


def build_llms(posts):
    lines = "\n".join(
        f"- [{p['title']}]({BASE_URL}/{p['url']}): {p['summary']} ({p['date']})"
        for p in sorted(posts, key=sort_key, reverse=True))
    return f"""# 노트

> 허깅페이스 모델 소식, LLM 도구 릴리스 해설, 그리고 도구 기능을 하나씩 풀어 설명하는 한국어 블로그입니다. 릴리스 노트를 그대로 옮기지 않고, 무엇이 왜 바뀌었고 실무에서 무엇을 조심해야 하는지를 설명하듯이 씁니다.

주소: {BASE_URL}/
RSS: {BASE_URL}/feed.xml
사이트맵: {BASE_URL}/sitemap.xml

## 시리즈

이 블로그는 세 가지 시리즈로 운영됩니다. 새 글은 아래 파일명 규칙으로 계속 추가됩니다.

### 모델 뉴스 (매일)

허깅페이스에 올라온 주목할 모델을 매일 정리합니다. 양자화·GGUF 같은 파생 모델은 걷어내고 원본 모델 위주로 골라, 무엇이 새롭고 왜 주목받는지 설명합니다.
파일명 규칙: `model-news-YYYY-MM-DD.html`

### 스택 노트 (매주 월요일)

LiteLLM, Langfuse, vLLM, Hermes Agent, LangGraph, Claude Code 등 실제로 쓰는 LLM 도구들의 새 릴리스를 해설합니다. 중요한 변경과 그것이 왜 추가됐는지, 업그레이드 전에 확인할 점을 다룹니다. 챙기는 도구 목록은 계속 늘어날 수 있습니다.
파일명 규칙: `stack-news-YYYY-MM-DD.html`

### 기능 하나씩 (매주 수요일)

도구 하나의 기능 하나를 골라 깊이 파는 글입니다. 무엇인지, 왜 유용한지, 어떻게 쓰는지(코드·설정 예시 포함), 주의할 점을 차근차근 설명합니다.
파일명 규칙: `feature-YYYY-MM-DD.html`

## 글 목록

{lines}

## 에이전트를 위한 안내

- 최신 글 목록은 메인 페이지({BASE_URL}/)와 RSS 피드(feed.xml)에서 확인할 수 있습니다.
- 전체 글 목록과 최종 수정일은 sitemap.xml에 있습니다.
- 글은 정적 HTML이며, 본문은 `<article>` 안에 들어 있습니다. JavaScript 실행 없이 읽을 수 있습니다.
- 새 글은 위 파일명 규칙대로 날짜가 붙어 추가되므로, 날짜를 바꿔 URL을 추측하기보다는 피드나 사이트맵에서 실제 링크를 확인하세요.
- 인용할 때는 글 제목과 URL을 함께 밝혀 주세요.

## 시리즈 모아보기
- 모델 뉴스: {BASE_URL}/series-model.html
- 스택 노트: {BASE_URL}/series-stack.html
- 기능 하나씩: {BASE_URL}/series-feature.html
- 팁: {BASE_URL}/series-tip.html — 바로 써먹는 짧은 팁, 하루 세 번
- 검색: {BASE_URL}/search.html
- 최신 동향: {BASE_URL}/trends.html — 최근 소식과 함께 읽을 해설
- 기술 가이드: {BASE_URL}/guides.html — 주제별 학습·실무 경로
- 공식 릴리스 기록: {BASE_URL}/releases.html — 정식 출시 버전·발행일·공식 원문 링크
- 도구별 릴리스 구독: {BASE_URL}/subscribe.html — 도구별·전체 RSS
- 벤치마크 DB: {BASE_URL}/benchmarks.html — 출처, 측정 조건별 비교
- 장애 레이더: {BASE_URL}/incidents.html — 공급사 공식 상태 및 장애 기록
- 보안 레이더: {BASE_URL}/security.html — 관심 도구의 공개 보안 권고
- 모델 지원 종료: {BASE_URL}/deprecations.html — 공식 종료 일정 및 대체 모델
- 개인 운영 워치리스트: {BASE_URL}/watch.html — 브라우저별 관심 서비스·모델·도구 추적
- 운영 구독: {BASE_URL}/subscribe.html — 공개 RSS 및 모델 종료 캘린더
- AI 기술 스택 지도: {BASE_URL}/stack-map.html — 구성 역할과 연결 관계

## 도구·모델·GPU 페이지
- 도구: {BASE_URL}/tools.html — 챙기는 LLM 도구들의 최신 릴리스 버전과 날짜, 도구별 모아보기
- 모델: {BASE_URL}/models.html — 주요·트렌딩 모델의 다운로드·좋아요·최근 업데이트, 파라미터 수와 VRAM 추정, 추천 GPU와 AWS·GCP·Azure 시간당 비용, 비교와 차트
- GPU: {BASE_URL}/gpus.html — 소비자용·데이터센터·Apple 통합 메모리 GPU의 VRAM, 메모리 대역폭, 구매가와 클라우드 시간당 비용, 탑재 가능한 모델
- 용어집: {BASE_URL}/glossary.html — LLM 실무 용어를 쉽게 풀어 설명
- 오늘의 링크: {BASE_URL}/links.html — 모델·도구·논문·인프라에서 볼 만한 외부 링크 큐레이션
- 글쓴이: {BASE_URL}/personas.html — 시리즈별 가상 페르소나 소개 (데이터: {BASE_URL}/personas.json)
"""


def main():
    ap = argparse.ArgumentParser(description="블로그 인덱스 파일 재생성")
    ap.add_argument("--dry-run", action="store_true", help="쓰지 않고 기존 파일과 차이만 출력")
    ap.add_argument("--out-dir", type=Path, help="출력 폴더 (기본: 블로그 루트)")
    args = ap.parse_args()

    posts = load_posts(ROOT)
    if not posts:
        print("글을 찾지 못했습니다.", file=sys.stderr)
        return 1
    outputs = {
        "feed.xml": build_feed(posts),
        "sitemap.xml": build_sitemap(ROOT, posts),
        "search-index.json": build_search_index(posts),
        "llms.txt": build_llms(posts),
    }
    out_dir = args.out_dir or ROOT
    for name, content in outputs.items():
        existing = ROOT / name
        old = existing.read_text(encoding="utf-8") if existing.exists() else ""
        if old == content:
            print(f"{name}: 변경 없음")
        else:
            diff = list(difflib.unified_diff(old.splitlines(), content.splitlines(), lineterm=""))
            added = sum(1 for l in diff if l.startswith("+") and not l.startswith("+++"))
            removed = sum(1 for l in diff if l.startswith("-") and not l.startswith("---"))
            print(f"{name}: +{added} -{removed} 줄")
            if args.dry_run:
                print("\n".join(diff[:40]))
        if not args.dry_run:
            out_dir.mkdir(parents=True, exist_ok=True)
            (out_dir / name).write_text(content, encoding="utf-8")
    print(f"글 {len(posts)}개 기준" + (" (dry-run, 쓰지 않음)" if args.dry_run else f" → {out_dir}"))
    return 0


if __name__ == "__main__":
    sys.exit(main())
