#!/usr/bin/env python3
"""매일 허깅페이스 트렌딩 모델을 정리해 블로그 글(HTML)로 만든다.

- 허브 API에서 trendingScore 순으로 모델을 가져온다.
- GGUF/양자화/언센서드 같은 파생 모델은 걷어내고 원본 위주로 고른다.
- model-news-YYYY-MM-DD.html 을 만들고 index.html 최근 글 맨 위에 카드를 넣는다.
이미 오늘 글이 있으면 아무것도 하지 않는다.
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

DERIVATIVE = re.compile(
    r"(gguf|quant|uncensored|abliterat|heretic|fp8|nvfp4|mlx|awq|gptq|exl|"
    r"lora|dflash|strata|obliterat|unbound|derisked|distill|finetune|fine-tune)",
    re.IGNORECASE,
)

TASK_KO = {
    "text-generation": "텍스트 생성",
    "image-text-to-text": "멀티모달 (이미지+텍스트)",
    "text-to-image": "이미지 생성",
    "image-to-image": "이미지 편집",
    "text-to-video": "영상 생성",
    "image-to-video": "이미지→영상",
    "video-to-video": "영상 편집",
    "automatic-speech-recognition": "음성 인식",
    "text-to-speech": "음성 합성",
    "audio-text-to-text": "오디오 이해",
    "image-classification": "이미지 분류",
    "object-detection": "객체 탐지",
    "feature-extraction": "임베딩",
    "sentence-similarity": "문장 임베딩",
    "translation": "번역",
    "summarization": "요약",
    "image-to-3d": "이미지→3D",
    "mask-generation": "세그멘테이션",
}


def fetch_models(limit=120):
    url = (
        "https://huggingface.co/api/models?sort=trendingScore&direction=-1"
        f"&limit={limit}&full=true"
    )
    req = urllib.request.Request(url, headers={"User-Agent": "muse-blog-model-news"})
    with urllib.request.urlopen(req, timeout=30) as resp:
        return json.load(resp)


def license_of(model):
    for tag in model.get("tags") or []:
        if tag.startswith("license:"):
            return tag.split(":", 1)[1]
    return None


def pick(models, count=8):
    picked, seen_orgs = [], {}
    for m in models:
        mid = m.get("id") or ""
        if not mid or DERIVATIVE.search(mid):
            continue
        if m.get("private") or m.get("gated"):
            continue
        org = mid.split("/")[0].lower() if "/" in mid else ""
        if seen_orgs.get(org, 0) >= 2:
            continue
        seen_orgs[org] = seen_orgs.get(org, 0) + 1
        picked.append(m)
        if len(picked) >= count:
            break
    return picked


def fmt(n):
    if n is None:
        return "-"
    if n >= 1_000_000:
        return f"{n / 1_000_000:.1f}M"
    if n >= 1_000:
        return f"{n / 1_000:.1f}k"
    return str(n)


def model_section(m, headline=False):
    mid = html.escape(m["id"])
    task = TASK_KO.get(m.get("pipeline_tag") or "", m.get("pipeline_tag") or "모델")
    meta = [task]
    lic = license_of(m)
    if lic:
        meta.append(html.escape(lic))
    meta.append(f"좋아요 {fmt(m.get('likes'))}")
    meta.append(f"다운로드 {fmt(m.get('downloads'))}")
    created = (m.get("createdAt") or "")[:10]
    if created:
        meta.append(f"{created} 공개")
    tag = "h3"
    return (
        f'      <{tag}><a href="https://huggingface.co/{mid}">{mid}</a></{tag}>\n'
        f'      <p class="news-meta">{" · ".join(meta)}</p>\n'
    )


def main():
    today = datetime.now(KST)
    date_str = today.strftime("%Y-%m-%d")
    date_ko = f"{today.year}년 {today.month}월 {today.day}일"
    weekday = "월화수목금토일"[today.weekday()]
    out = ROOT / f"model-news-{date_str}.html"
    if out.exists():
        print(f"{out.name} already exists, skipping")
        return 0

    models = pick(fetch_models())
    if len(models) < 3:
        print("not enough models fetched", file=sys.stderr)
        return 1

    lead_model = models[0]["id"]
    sections = []
    sections.append("      <h2>오늘의 헤드라인</h2>")
    sections.append(model_section(models[0], headline=True))
    sections.append(
        f"      <p>오늘 허깅페이스 트렌딩 1위는 <strong>{html.escape(lead_model)}</strong>입니다. "
        "파생 모델을 걷어낸 원본 기준으로, 아래 모델들이 지금 허브에서 가장 주목받고 있어요.</p>"
    )
    sections.append("      <h2>주목할 모델</h2>")
    for m in models[1:5]:
        sections.append(model_section(m))
    if len(models) > 5:
        sections.append("      <h2>짧게 보는 소식</h2>\n      <ul>")
        for m in models[5:]:
            task = TASK_KO.get(m.get("pipeline_tag") or "", m.get("pipeline_tag") or "모델")
            sections.append(
                f'        <li><strong><a href="https://huggingface.co/{html.escape(m["id"])}">'
                f'{html.escape(m["id"])}</a></strong> — {html.escape(task)}, '
                f"좋아요 {fmt(m.get('likes'))}, 다운로드 {fmt(m.get('downloads'))}</li>"
            )
        sections.append("      </ul>")

    body = "\n".join(sections)
    page = f"""<!doctype html>
<html lang="ko">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>모델 뉴스 · {date_ko} · Junsu의 블로그</title>
  <meta name="description" content="허깅페이스에 올라온 주목할 모델들을 매일 정리하는 모델 뉴스, {date_ko} 호입니다.">
  <link rel="stylesheet" href="style.css">
</head>
<body>
  <header class="site-header">
    <a class="logo" href="./">Junsu의 블로그</a>
    <nav><a href="https://github.com/restato">GitHub</a></nav>
  </header>
  <main>
    <article class="post">
      <p class="eyebrow">모델 뉴스 · Hugging Face</p>
      <time datetime="{date_str}">{date_ko} {weekday}요일</time>
      <h1>오늘의 모델 뉴스: {html.escape(lead_model.split('/')[-1])}가 트렌딩 1위</h1>
      <p class="lead">허깅페이스에 올라온 모델 중 지금 가장 주목받는 것들을 정리했어요. 양자화·파인튜닝 파생 모델은 빼고 원본 위주로 골랐습니다.</p>
{body}
      <p class="news-source">수치는 {date_ko} 허깅페이스 트렌딩 기준 스냅샷입니다. 모델별 상세 스펙과 라이선스는 각 모델 페이지에서 확인하세요.</p>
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
        f'        <h3><a href="model-news-{date_str}.html">모델 뉴스 · {date_ko}</a></h3>\n'
        f"        <p>허깅페이스 트렌딩 모델 정리 — 오늘의 1위는 {html.escape(lead_model)}.</p>\n"
        f"      </article>\n"
    )
    marker = "<!-- MODEL_NEWS_CARDS -->"
    if marker in text and f"model-news-{date_str}.html" not in text:
        text = text.replace(marker, marker + "\n" + card, 1)
        index.write_text(text, encoding="utf-8")

    print(f"wrote {out.name} with {len(models)} models")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
